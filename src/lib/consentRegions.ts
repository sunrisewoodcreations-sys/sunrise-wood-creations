// Countries whose law (GDPR / UK GDPR / Swiss rules) requires opt-in before analytics cookies.
const OPT_IN_COUNTRIES = new Set([
  "AT","BE","BG","HR","CY","CZ","DK","EE","FI","FR","DE","GR","HU","IE","IT","LV","LT","LU","MT","NL","PL","PT","RO","SK","SI","ES","SE",
  "IS","LI","NO","GB","CH"
]);

export function consentRequiredFor(country: string | null | undefined): boolean {
  return !!country && OPT_IN_COUNTRIES.has(country.toUpperCase());
}
