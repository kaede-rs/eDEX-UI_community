// MaxMind credentials never cross to the renderer. getSettings
// replaces a stored account ID / license key with this sentinel;
// saveSettings maps the sentinel back to the on-disk value before
// validation, so an editor save that did not touch the fields
// keeps them, clearing a field deletes them, and typing a new
// value replaces them. The settings editor displays the sentinel
// as "********" (a real key of exactly eight asterisks would be
// read as "unchanged" — acceptable, MaxMind keys are longer).
export const MAXMIND_UNCHANGED = "__edex_unchanged__";
export const MAXMIND_DISPLAY = "********";
