// Tool registry (S3). To add a tool, add its page (an HTML entry in vite.config.ts) and one entry here.
// The shell builds the navigation from this list; nothing else in the shell needs to change.

export interface Tool {
  /** Path of the tool's page, relative to the site root. */
  route: string;
  title: string;
  description: string;
}

export const TOOLS: Tool[] = [
  {
    route: './',
    title: 'Membership lookup',
    description: 'Find every reference set and NCTS ValueSet that contains a concept.',
  },
  {
    route: './subset.html',
    title: 'Subset lookup',
    description: 'Pick one reference set or ValueSet and search within its members.',
  },
];
export const SUBSET_ROUTE = TOOLS[1]!.route;

export const SITE_TITLE = 'SCT-AU and AMT tools';
export const ABOUT_ROUTE = './about.html';

/** Repository URL, set at build time; used for the feedback link. */
export const REPO_URL: string = (import.meta.env.VITE_REPO_URL as string | undefined) ?? '';

/** Shrimp terminology browser, opened on the SCT-AU edition. */
export const shrimpUrl = (sctid: string): string =>
  `https://ontoserver.csiro.au/shrimp/?concept=${sctid}&system=${encodeURIComponent('http://snomed.info/sct')}` +
  `&versionId=${encodeURIComponent('http://snomed.info/sct/32506021000036107')}`;

export const LICENCE_NOTICE =
  'This material includes SNOMED Clinical Terms™ (SNOMED CT®) which is used by permission of the International ' +
  'Health Terminology Standards Development Organisation (IHTSDO). All rights reserved. SNOMED CT® was originally ' +
  'created by The College of American Pathologists. “SNOMED” and “SNOMED CT” are registered trademarks of the IHTSDO. ' +
  'SNOMED CT-AU and Australian Medicines Terminology content is copyright Australian Digital Health Agency.';
