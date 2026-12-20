// Client-side Google Drive file picker: Google Identity Services (token
// client) for auth + the Picker API for selection, both loaded lazily since
// most sessions never touch this feature. Picked files are downloaded (or,
// for native Google Docs, exported) into plain File objects so the caller
// can feed them through the exact same validation/upload path as a locally
// dropped file -- Drive is only ever an alternate file-acquisition step.
const DRIVE_FILE_SCOPE = "https://www.googleapis.com/auth/drive.file";
const GIS_SRC = "https://accounts.google.com/gsi/client";
const GAPI_SRC = "https://apis.google.com/js/api.js";

type TokenClient = {
  callback: (response: { error?: string; access_token: string }) => void;
  error_callback: (error: { type: string }) => void;
  requestAccessToken: (options: { prompt: string }) => void;
};
type PickedDoc = { id: string; name: string; mimeType: string };
type PickerData = { action: string; docs?: PickedDoc[] };
type GoogleNamespace = {
  accounts: { oauth2: { initTokenClient: (options: { client_id: string; scope: string; callback: () => void }) => TokenClient } };
  picker: {
    DocsView: new (viewId: unknown) => { setMimeTypes: (mimeTypes: string) => unknown };
    ViewId: { DOCS: unknown };
    PickerBuilder: new () => {
      addView: (view: unknown) => PickerBuilder;
      setOAuthToken: (token: string) => PickerBuilder;
      setDeveloperKey: (key: string) => PickerBuilder;
      setCallback: (callback: (data: PickerData) => void) => PickerBuilder;
      build: () => { setVisible: (visible: boolean) => void };
    };
    Action: { PICKED: string; CANCEL: string };
  };
};
type PickerBuilder = InstanceType<GoogleNamespace["picker"]["PickerBuilder"]>;
type GapiNamespace = { load: (name: string, options: { callback: () => void; onerror: () => void }) => void };

function googleGlobal(): GoogleNamespace {
  return (window as unknown as { google: GoogleNamespace }).google;
}
function gapiGlobal(): GapiNamespace {
  return (window as unknown as { gapi: GapiNamespace }).gapi;
}

function loadScript(src: string) {
  return new Promise<void>((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) { resolve(); return; }
    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(`Skript yuklanmadi: ${src}`));
    document.head.appendChild(script);
  });
}

let gisReady: Promise<void> | null = null;
let pickerReady: Promise<void> | null = null;
let tokenClient: TokenClient | null = null;

function ensureGis() {
  return (gisReady ??= loadScript(GIS_SRC));
}
function ensurePicker() {
  return (pickerReady ??= loadScript(GAPI_SRC).then(
    () =>
      new Promise<void>((resolve, reject) => {
        gapiGlobal().load("picker", { callback: resolve, onerror: () => reject(new Error("Google Picker yuklanmadi.")) });
      })
  ));
}

async function getAccessToken(clientId: string): Promise<string> {
  await ensureGis();
  return new Promise((resolve, reject) => {
    const google = googleGlobal();
    tokenClient ??= google.accounts.oauth2.initTokenClient({ client_id: clientId, scope: DRIVE_FILE_SCOPE, callback: () => {} });
    tokenClient.callback = (response) => {
      if (response.error) reject(new Error(response.error));
      else resolve(response.access_token);
    };
    tokenClient.error_callback = (e) => reject(new Error(e.type));
    tokenClient.requestAccessToken({ prompt: "" });
  });
}

async function openPicker(accessToken: string, apiKey: string): Promise<PickedDoc[]> {
  await ensurePicker();
  const google = googleGlobal();
  return new Promise((resolve) => {
    const docsView = new google.picker.DocsView(google.picker.ViewId.DOCS).setMimeTypes(
      [
        "application/pdf",
        "text/plain",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "application/vnd.google-apps.document",
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        "application/vnd.google-apps.presentation",
      ].join(",")
    );
    const picker = new google.picker.PickerBuilder()
      .addView(docsView)
      .setOAuthToken(accessToken)
      .setDeveloperKey(apiKey)
      .setCallback((data) => {
        if (data.action === google.picker.Action.PICKED) resolve(data.docs ?? []);
        else if (data.action === google.picker.Action.CANCEL) resolve([]);
      })
      .build();
    picker.setVisible(true);
  });
}

// Google Docs/Sheets/Slides aren't backed by file bytes -- they must be
// exported to a concrete format instead of downloaded with alt=media.
const NATIVE_EXPORT: Record<string, { mimeType: string; extension: string }> = {
  "application/vnd.google-apps.document": {
    mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    extension: ".docx",
  },
  "application/vnd.google-apps.presentation": {
    mimeType: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    extension: ".pptx",
  },
};

async function downloadPickedFile(doc: PickedDoc, accessToken: string): Promise<File> {
  const native = NATIVE_EXPORT[doc.mimeType];
  const url = native
    ? `https://www.googleapis.com/drive/v3/files/${doc.id}/export?mimeType=${encodeURIComponent(native.mimeType)}`
    : `https://www.googleapis.com/drive/v3/files/${doc.id}?alt=media`;
  const response = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!response.ok) throw new Error(`${doc.name}: Google Drive’dan yuklab olinmadi.`);
  const blob = await response.blob();
  const name = native && !doc.name.toLowerCase().endsWith(native.extension) ? `${doc.name}${native.extension}` : doc.name;
  return new File([blob], name, { type: native ? native.mimeType : blob.type });
}

export async function pickFilesFromDrive(clientId: string, apiKey: string): Promise<File[]> {
  const accessToken = await getAccessToken(clientId);
  const picked = await openPicker(accessToken, apiKey);
  return Promise.all(picked.map((doc) => downloadPickedFile(doc, accessToken)));
}
