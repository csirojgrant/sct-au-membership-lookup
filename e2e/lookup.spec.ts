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

test('AT-2: a changed last digit is rejected before lookup', async ({ page }) => {
  const dataRequests: string[] = [];
  page.on('request', (r) => r.url().includes('/data/index/') && dataRequests.push(r.url()));
  await lookUp(page, '933477721000036103');
  await expect(page.getByRole('alert')).toContainText('Invalid check digit');
  await expect(page.locator('#results')).toBeEmpty();
  expect(dataRequests).toEqual([]);
});

test('AT-3: letters, empty input and 19 digits are rejected with an input error', async ({ page }) => {
  for (const [value, message] of [
    ['abc', 'digits only'],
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
  await expect(page.locator('#results')).toContainText(/Not in any of the 3 refsets and 2 ValueSets harvested on \d{1,2} \w+ \d{4}\./);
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
