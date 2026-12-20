// Backend stays locale-agnostic (kafedra/fan names come back as this full
// object, see backend/admin_api.py's _nomi_object()) -- the frontend picks
// which variant to show for the current site locale.
export type LocalizedName = { uz: string; en: string; ru: string; ar: string };

export function localizedName(name: LocalizedName | null | undefined, locale: string) {
  if (!name) return "";
  return name[locale as keyof LocalizedName] || name.uz;
}
