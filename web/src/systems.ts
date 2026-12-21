// Short names for code systems, for places too narrow for the full URI. The URI is always shown somewhere too.
const KNOWN: Record<string, string> = {
  'http://snomed.info/sct': 'SNOMED CT',
  'http://loinc.org': 'LOINC',
  'http://unitsofmeasure.org': 'UCUM',
  'urn:ietf:bcp:47': 'BCP 47 language tag',
  'http://www.abs.gov.au/ausstats/abs@.nsf/mf/1220.0': 'ANZSCO',
  'http://www.abs.gov.au/ausstats/abs@.nsf/mf/1292.0': 'ANZSIC',
  'https://www.humanservices.gov.au/organisations/health-professionals/enablers/air-vaccine-code-formats': 'AIR vaccine code',
};

/** A known short name, or the last segment of the URI. */
export const systemLabel = (system: string): string => KNOWN[system] ?? (system.replace(/[/#:]+$/, '').split(/[/:]/).pop() || system);
