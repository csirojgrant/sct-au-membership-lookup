import { expect, test, type Page } from '@playwright/test';
import { loadEndpointFixture } from '../harvester/src/fixtureEndpoint.ts';

const OXYCODONE = '933477721000036102';

async function lookUp(page: Page, code: string) {
  await page.goto('./');
  await page.getByLabel('Concept identifier (SCTID)').fill(code);
  await page.getByRole('button', { name: 'Look up' }).click();
}

test('AT-1: Oxycodone (WGR) 5 mg tablet shows its PT, status and refsets', async ({ page }) => {
  await lookUp(page, OXYCODONE);
  await expect(page.locator('#concept-pt')).toHaveText('Oxycodone (WGR) 5 mg tablet');
  await expect(page.locator('#concept-status')).toHaveText('Active');
  const refsets = page.getByRole('table', { name: 'Reference sets containing this concept' });
  await expect(refsets.getByRole('row', { name: /Schedule 8 medications reference set/ })).toContainText('1050951000168102');
  await expect(refsets.getByRole('row', { name: /Trade product unit of use reference set/ })).toContainText('929360031000036100');
  await expect(page.getByRole('link', { name: /View concept in Shrimp/ })).toHaveAttribute('href', new RegExp(`concept=${OXYCODONE}`));
  await expect(page).toHaveURL(new RegExp(`\\?code=${OXYCODONE}$`));
});

test('AT-1b: Oxycodone (WGR) 5 mg tablet is in the australian-medication-1 ValueSet', async ({ page }) => {
  await page.goto(`./?code=${OXYCODONE}`); // shareable URL (L8)
  const valuesets = page.getByRole('table', { name: 'NCTS ValueSets containing this concept' });
  const row = valuesets.getByRole('row', { name: /Australian Medication/i });
  await expect(row).toContainText('https://healthterminologies.gov.au/fhir/ValueSet/australian-medication-1');
  await expect(row).toContainText('1.0.2');
  await expect(row).toContainText('active');
});

// Codes from other code systems can be all digits too, so an SCTID is only checked once the code is found
// to be in no set.
test('AT-2: a changed last digit is rejected as an invalid SCTID', async ({ page }) => {
  await lookUp(page, '933477721000036103');
  await expect(page.getByRole('alert')).toContainText('Invalid check digit');
  await expect(page.locator('#results')).toBeEmpty();
  await expect(page).not.toHaveURL(/code=/);
});

test('AT-3: unknown letters, empty input and 19 digits are rejected with an input error', async ({ page }) => {
  for (const [value, message] of [
    ['abc', '“abc” is not a code in any harvested set'],
    ['', 'Enter an SCTID'],
    ['9334777210000361020', '6 to 18 digits'],
  ] as const) {
    await lookUp(page, value);
    await expect(page.getByRole('alert')).toContainText(message);
    await expect(page.getByLabel('Concept identifier (SCTID)')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#results')).toBeEmpty();
  }
});

test('L5: an inactive concept shows a banner and still lists its memberships', async ({ page }) => {
  const inactive = Object.values(loadEndpointFixture().expansions)
    .flatMap((e) => e.contains ?? [])
    .find((c) => c.inactive)!;
  await lookUp(page, inactive.code);
  await expect(page.locator('#inactive-banner')).toContainText('This concept is inactive');
  await expect(page.locator('#concept-status')).toHaveText('Inactive');
  await expect(page.getByRole('table', { name: 'Reference sets containing this concept' }).getByRole('row')).not.toHaveCount(0);
});

test('L6: a concept in no set gets a clear message and a Shrimp link', async ({ page }) => {
  await lookUp(page, '138875005');
  await expect(page.locator('#results')).toContainText(/Not in any of the 3 refsets and 4 ValueSets harvested on \d{1,2} \w+ \d{4}\./);
  await expect(page.getByRole('link', { name: /Check that this concept exists in Shrimp/ })).toBeVisible();
});

test('L7: results export as CSV', async ({ page }) => {
  await lookUp(page, OXYCODONE);
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download CSV' }).click()]);
  expect(download.suggestedFilename()).toBe(`membership-${OXYCODONE}.csv`);
});

test('S1, S2: the About page and footer show the harvest date, trigger entry and licence notice', async ({ page }) => {
  await page.goto('./about.html');
  await expect(page.locator('#harvest-date')).toHaveText(/\d{1,2} \w+ \d{4}/);
  await expect(page.locator('#licence')).toContainText('SNOMED Clinical Terms');
  await expect(page.locator('#failures')).toContainText('australian-dhs-modified-pbs-item-1');
  const footer = page.locator('#site-footer');
  await expect(footer).toContainText('SNOMED CT-AU 30 November 2026');
  await expect(footer).toContainText('SNOMED Clinical Terms');
  await page.goto('./');
  await expect(page.locator('#site-footer')).toContainText('SNOMED CT-AU 30 November 2026');
});

test('type-ahead: typing a name asks the terminology server once and picking a suggestion runs the lookup', async ({ page }) => {
  const searches: string[] = [];
  await page.route('**/ValueSet/$expand**', async (route) => {
    // One POST searches SNOMED CT-AU and the ValueSets that hold codes from other code systems.
    expect(route.request().method()).toBe('POST');
    const params = (route.request().postDataJSON() as { parameter: { name: string; valueString?: string; valueInteger?: number; resource?: { compose: { include: { system?: string; version?: string; valueSet?: string[] }[] } } }[] }).parameter;
    const param = (name: string) => params.find((p) => p.name === name)!;
    searches.push(param('filter').valueString ?? '');
    expect(param('count').valueInteger).toBe(5);
    expect(param('valueSet').resource!.compose.include).toEqual([
      { system: 'http://snomed.info/sct', version: 'http://snomed.info/sct/32506021000036107' },
      { valueSet: ['https://healthterminologies.gov.au/fhir/ValueSet/australian-vaccine-1|1.0.2'] },
      { valueSet: ['https://healthterminologies.gov.au/fhir/ValueSet/australian-vaccine-2|2.0.1'] },
    ]);
    await route.fulfill({
      contentType: 'application/fhir+json',
      body: JSON.stringify({
        resourceType: 'ValueSet',
        expansion: {
          contains: [
            { system: 'http://snomed.info/sct', code: '21821011000036104', display: 'Oxycodone', designation: [{ use: { code: '900000000000003001' }, value: 'Oxycodone (medicinal product)' }] },
            { system: 'http://snomed.info/sct', code: OXYCODONE, display: 'Oxycodone (WGR) 5 mg tablet', designation: [{ use: { code: '900000000000003001' }, value: 'Oxycodone (WGR) 5 mg tablet (trade product unit of use)' }] },
          ],
        },
      }),
    });
  });
  await page.goto('./');
  const input = page.getByRole('combobox', { name: 'Concept identifier (SCTID) or name' });
  await input.pressSequentially('oxycod', { delay: 30 });
  const options = page.getByRole('listbox', { name: 'Matching concepts' }).getByRole('option');
  await expect(options).toHaveCount(2);
  await expect(options.nth(1)).toContainText('Oxycodone (WGR) 5 mg tablet (trade product unit of use)');
  expect(searches).toEqual(['oxycod']); // debounced: one request, not one per keystroke

  await input.press('ArrowDown');
  await input.press('ArrowDown');
  await expect(input).toHaveAttribute('aria-activedescendant', 'code-option-1');
  await input.press('Enter');
  await expect(input).toHaveValue(OXYCODONE);
  await expect(page.locator('#concept-pt')).toHaveText('Oxycodone (WGR) 5 mg tablet');
  await expect(page.getByRole('listbox', { name: 'Matching concepts' })).toBeHidden();
});

const AIR = 'https://www.humanservices.gov.au/organisations/health-professionals/enablers/air-vaccine-code-formats';

test('a code from another code system is looked up like any other, and names its code system', async ({ page }) => {
  await lookUp(page, 'ABRSV');
  await expect(page.locator('#concept-pt')).toHaveText('ABRYSVO');
  await expect(page.locator('#concept-system')).toHaveText(AIR);
  await expect(page.locator('#summary')).toHaveText('Found in 0 refsets and 2 ValueSets.');
  await expect(page.getByRole('link', { name: /View concept in Shrimp/ })).toHaveCount(0);
  const valuesets = page.getByRole('table', { name: 'NCTS ValueSets containing this concept' });
  await expect(valuesets.getByRole('row').filter({ hasText: 'https://healthterminologies.gov.au/fhir/ValueSet/australian-vaccine-2' })).toContainText('Current version');
  await expect(page).toHaveURL(/\?code=ABRSV$/);

  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download CSV' }).click()]);
  const csv = (await (await import('node:fs/promises')).readFile(await download.path(), 'utf8')).split('\r\n');
  expect(csv[0]).toContain('concept_id,code_system,concept_term');
  expect(csv[1]).toContain(`ABRSV,${AIR},ABRYSVO,true,valueset`);
});

test('type-ahead: a suggestion from another code system shows its code system and runs the lookup', async ({ page }) => {
  await page.route('**/ValueSet/$expand**', (route) =>
    route.fulfill({
      contentType: 'application/fhir+json',
      body: JSON.stringify({
        resourceType: 'ValueSet',
        expansion: {
          contains: [
            { system: 'http://snomed.info/sct', code: '1304201000168105', display: 'Abrysvo', designation: [{ use: { code: '900000000000003001' }, value: 'Abrysvo (trade product)' }] },
            { system: AIR, code: 'ABRSV', display: 'ABRYSVO' },
          ],
        },
      }),
    }),
  );
  await page.goto('./');
  await page.getByRole('combobox').pressSequentially('abrys', { delay: 30 });
  const options = page.getByRole('listbox', { name: 'Matching concepts' }).getByRole('option');
  await expect(options).toHaveCount(2);
  await expect(options.nth(1)).toContainText('AIR vaccine code');
  await options.nth(1).click();
  await expect(page.locator('#concept-pt')).toHaveText('ABRYSVO');
  await expect(page.locator('#concept-system')).toHaveText(AIR);
});

test('type-ahead: an identifier being typed is not sent to the terminology server', async ({ page }) => {
  let searches = 0;
  await page.route('**/ValueSet/$expand**', (route) => {
    searches++;
    return route.abort();
  });
  await page.goto('./');
  await page.getByRole('combobox').pressSequentially('93347772', { delay: 20 });
  await page.waitForTimeout(800);
  expect(searches).toBe(0);
});