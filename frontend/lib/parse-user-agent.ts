/** Small, dependency-free browser/OS summary for the super_admin "Faol
 * sessiyalar" table -- good enough for "which browser, which device" at a
 * glance, not a full UA parser. Falls back to the raw string when nothing
 * recognizable matches, so a new/mobile UA is still shown, just unparsed.
 */
export function parseUserAgent(userAgent: string | null): string {
  if (!userAgent) return "";
  const ua = userAgent;

  let browser = "";
  if (/edg\//i.test(ua)) browser = "Edge";
  else if (/opr\/|opera/i.test(ua)) browser = "Opera";
  else if (/chrome\//i.test(ua) && !/chromium/i.test(ua)) browser = "Chrome";
  else if (/firefox\//i.test(ua)) browser = "Firefox";
  else if (/safari\//i.test(ua) && /version\//i.test(ua)) browser = "Safari";
  else if (/chromium\//i.test(ua)) browser = "Chromium";

  let os = "";
  if (/windows/i.test(ua)) os = "Windows";
  else if (/android/i.test(ua)) os = "Android";
  else if (/iphone|ipad|ipod/i.test(ua)) os = "iOS";
  else if (/mac os x/i.test(ua)) os = "macOS";
  else if (/linux/i.test(ua)) os = "Linux";

  if (!browser && !os) return ua;
  return [browser, os].filter(Boolean).join(" / ");
}
