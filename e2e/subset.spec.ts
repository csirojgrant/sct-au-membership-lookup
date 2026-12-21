import { expect, test, type Page } from '@playwright/test';

const OXYCODONE = '933477721000036102';
const VS = 'https://healthterminologies.gov.au/fhir/ValueSet/';

async function lookUp(page: Page, code: string) {
  await page.goto('./');
  await page.getByLabel('Concept identifier (SCTID) or name').fill(code);
  await page.getByRole('button', { name: 'Look up' }).click();
  await expect(page.locator('#concept-pt')).toBeVisible();
}

test('Version Note: an older generation says a later version exists and lists its relatives', async ({ page }) => {
  await lookUp(page, OXYCODONE);
  const valuesets = page.getByRole('table', { name: 'NCTS ValueSets containing this concept' });
  await expect(valuesets.getByRole('columnheader')).toHaveText(['Title', 'Canonical URL', 'Version', 'Version Note', 'Status', 'Expansion size']);

  const vaccine1 = valuesets.getByRole('row').filter({ hasText: `${VS}australian-vaccine-1` });
  const note = vaccine1.getByRole('button', { name: 'Later version exists' });
  await expect(note).toHaveAttribute('aria-expanded', 'false');
  // A ValueSet with no other generation is simply current, with nothing to open.
  const medication = valuesets.getByRole('row').filter({ hasText: `${VS}australian-medication-1` });
  await expect(medication).toContainText('Current version');
  await expect(medication.getByRole('button')).toHaveCount(0);

  await note.focus();
  await page.keyboard.press('Enter');
  await expect(note).toHaveAttribute('aria-expanded', 'true');
  const pop = page.getByRole('group', { name: 'Versions of Australian Vaccine' });
  await expect(pop).toBeVisible();
  await expect(pop.getByRole('listitem')).toHaveText([/australian-vaccine-1.*version 1\.0\.2.*This result/, /australian-vaccine-2.*version 2\.0\.1.*Current version/]);
  await page.keyboard.press('Escape');
  await expect(pop).toBeHidden();

  await note.hover();
  await expect(pop).toBeVisible();
  await pop.getByRole('link', { name: 'australian-vaccine-2' }).click();
  await expect(page).toHaveURL(/subset\.html\?set=.*australian-vaccine-2/);
  await expect(page.locator('#pinned-title')).toHaveText('Australian Vaccine');
  await expect(page.locator('#pinned')).toContainText('Current version');
});

test('Membership lookup is restored when returning to the page, until Clear is pressed', async ({ page }) => {
  await lookUp(page, OXYCODONE);
  await page.getByRole('link', { name: 'About', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'About', level: 1 })).toBeVisible();
  await page.getByRole('link', { name: 'Membership lookup' }).click();
  await expect(page.locator('#concept-pt')).toHaveText('Oxycodone (WGR) 5 mg tablet');
  await expect(page.getByRole('combobox')).toHaveValue(OXYCODONE);
  await expect(page).toHaveURL(new RegExp(`\\?code=${OXYCODONE}$`));

  await page.getByRole('button', { name: 'Clear' }).click();
  await expect(page.locator('#results')).toBeEmpty();
  await expect(page.getByRole('combobox')).toHaveValue('');
  await expect(page).not.toHaveURL(/code=/);

  await page.getByRole('link', { name: 'About', exact: true }).click();
  await page.getByRole('link', { name: 'Membership lookup' }).click();
  await expect(page.getByRole('heading', { name: 'Concept membership lookup' })).toBeVisible();
  await expect(page.locator('#results')).toBeEmpty();
});

test('Subset lookup: a set name in the results opens that subset, which can be searched and exported', async ({ page }) => {
  await lookUp(page, OXYCODONE);
  await page.getByRole('link', { name: 'Schedule 8 medications reference set' }).click();
  await expect(page.locator('#pinned-title')).toHaveText('Schedule 8 medications reference set');

  // Pinning lists the first 50 members and says there are more.
  const rows = page.getByRole('table', { name: 'Members of Schedule 8 medications reference set' }).locator('tbody tr');
  await expect(page.locator('#summary')).toHaveText('Showing the first 50 of 121 members. There are more.');
  await expect(rows).toHaveCount(50);
  const [all] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download CSV (all 121 members)' }).click()]);
  expect(all.suggestedFilename()).toBe('subset-1050951000168102.csv');
  await page.getByRole('button', { name: 'Show 50 more' }).click();
  await expect(rows).toHaveCount(100);

  // A text search within the subset.
  const search = page.getByLabel('Search within this subset');
  await search.fill('oxycodone wgr');
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(page.locator('#summary')).toContainText(/Showing all \d+ match(es)? for “oxycodone wgr”\./);
  await expect(rows.filter({ hasText: OXYCODONE })).toContainText('Oxycodone (WGR) 5 mg tablet');
  const [matches] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Download JSON/ }).click()]);
  expect(matches.suggestedFilename()).toBe('subset-1050951000168102-matches.json');

  // An SCTID search, then through to that concept's memberships.
  await search.fill(OXYCODONE);
  await search.press('Enter');
  await expect(rows).toHaveCount(1);
  await rows.getByRole('link', { name: OXYCODONE }).click();
  await expect(page.locator('#concept-pt')).toHaveText('Oxycodone (WGR) 5 mg tablet');

  // A blank search lists the first 50 again; Clear empties the results but keeps the pin.
  await page.goBack();
  await search.fill('');
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(rows).toHaveCount(50);
  await page.getByRole('button', { name: 'Clear' }).click();
  await expect(page.locator('#results')).toBeEmpty();
  await expect(page.locator('#pinned-title')).toHaveText('Schedule 8 medications reference set');
});

test('Subset lookup: pick a subset by name, and find it still pinned after visiting another page', async ({ page }) => {
  await page.goto('./subset.html');
  const picker = page.getByRole('combobox', { name: 'Reference set or ValueSet' });
  await picker.pressSequentially('vaccine');
  const options = page.getByRole('listbox', { name: 'Matching subsets' }).getByRole('option');
  await expect(options).toHaveCount(2);
  await options.filter({ hasText: 'australian-vaccine-1' }).click();

  await expect(page.locator('#pinned-title')).toHaveText('Australian Vaccine');
  await expect(page.locator('#pinned')).toContainText(`${VS}australian-vaccine-1`);
  await expect(page.locator('#pinned').getByRole('button', { name: 'Later version exists' })).toBeVisible();
  // Codes from every code system are listed, each with its code system.
  const AIR = 'https://www.humanservices.gov.au/organisations/health-professionals/enablers/air-vaccine-code-formats';
  await expect(page.locator('#pinned-systems')).toContainText(/http:\/\/snomed\.info\/sct \d+ codes/);
  await expect(page.locator('#pinned-systems')).toContainText(new RegExp(`${AIR.replaceAll('.', '\\.')} 10 codes`));
  await page.getByLabel('Search within this subset').fill('abrsv');
  await page.getByRole('button', { name: 'Search' }).click();
  const row = page.getByRole('table', { name: 'Members of Australian Vaccine' }).locator('tbody tr');
  await expect(row).toHaveCount(1);
  await expect(row).toContainText('ABRYSVO');
  await expect(row).toContainText(AIR);
  await expect(page.getByRole('table', { name: 'Members of Australian Vaccine' }).getByRole('columnheader')).toHaveText(['Name', 'Code', 'Code system', 'Status']);
  await page.getByLabel('Search within this subset').fill('oxycodone');
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(page.locator('#summary')).toContainText('for “oxycodone”');

  await page.getByRole('link', { name: 'About', exact: true }).click();
  await page.getByRole('link', { name: 'Subset lookup' }).click();
  await expect(page.locator('#pinned-title')).toHaveText('Australian Vaccine');
  await expect(page.getByLabel('Search within this subset')).toHaveValue('oxycodone');
  await expect(page.locator('#summary')).toContainText('for “oxycodone”');

  await page.getByRole('button', { name: 'Change subset' }).click();
  await expect(picker).toBeVisible();
  await expect(page.locator('#pinned')).toBeHidden();
});
