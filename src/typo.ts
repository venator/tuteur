// French typography for the text tuteur shows in French (the Assistant's tab): people type ordinary spaces and straight
// apostrophes; it prints the no-break spaces French needs and curly apostrophes. A site has its own for its pages.
const NNBSP = ' '; // narrow no-break space: before ; : ! ? % » and after «
const NBSP = ' '; // no-break space: between a number and its unit

export function typo(s: string | undefined | null): string {
  if (!s) return '';
  return s
    .replace(/'/g, '’')
    .replace(/[  ]+([;:!?%»])/g, `${NNBSP}$1`)
    .replace(/«[  ]+/g, `«${NNBSP}`)
    .replace(/(\d) (?=(?:h|ha|g|mg|l|m²|cl|°)(?![\p{L}\d]))/gu, `$1${NBSP}`)
    .replace(/(?<=\d) (?=\d)/g, NBSP); // digit groups: 891 757 080 00025
}
