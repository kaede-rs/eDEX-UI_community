// mime-types ships no types; only the two functions bridge/fs
// uses are declared.
declare module "mime-types" {
    export function lookup(pathOrExtension: string): string | false;
    export function charset(contentType: string): string | false;
}
