// Opens a page the way a person does: the menu button, then the group, then the page. Versions before 9 had one row of buttons.
const ID = { Job: 'Job/Pay' };
export async function goTo(p, x) {
  if (!(await p.locator('#side').count())) return p.click(`#nav [data-page="${x}"]`);
  const b = p.locator(`#nav [data-page="${ID[x] || x}"]`).first(), left = v => p.waitForFunction(v => { const s = document.getElementById('side'); return v ? s.getBoundingClientRect().left === 0 : getComputedStyle(s).visibility === 'hidden'; }, v);
  if (await p.evaluate(() => innerWidth < 900)) { if (!(await p.evaluate(() => document.body.classList.contains('menu-on')))) { await left(false); await p.locator('#menu:visible, #aiPage [data-v=menu]:visible').first().click(); } await left(true); }
  if (!(await b.isVisible())) { const g = b.locator('xpath=ancestor::div[contains(@class,"nav-g")]/button'); await g.click(); if (!(await b.isVisible())) await g.click(); }
  await b.click();
  if (x === 'Dashboard') await p.evaluate(() => { const f = document.getElementById('figures'); if (f && !f.open) f.querySelector('summary').click(); });
}
// The figures at the top of the dashboard, read without losing the page that is open.
export async function hero(p, id = 'heroIncome') {
  if (await p.locator('#' + id).count()) return p.innerText('#' + id); const at = await p.locator('#nav .active').getAttribute('data-page');
  await goTo(p, 'Dashboard'); const t = await p.innerText('#' + id); await goTo(p, at); return t;
}
