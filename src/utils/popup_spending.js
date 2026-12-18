async function renderSpending(refreshAdjustment = true) {
  const items = await chrome.storage.local.get([RECAPSpend.KEY, RECAPSpend.ADJUSTMENTS_KEY, 'options']);
  const totals = RECAPSpend.summary(items[RECAPSpend.KEY], RECAPSpend.quarter(),
    items[RECAPSpend.ADJUSTMENTS_KEY] || {});
  document.getElementById('spend-period').textContent = totals.quarter;
  document.getElementById('spend-total').textContent = RECAPSpend.dollars(totals.total);
  document.getElementById('spend-threshold').textContent = RECAPSpend.dollars(totals.threshold);
  document.getElementById('spend-progress').max = totals.threshold;
  document.getElementById('spend-progress').value = Math.min(totals.total, totals.threshold);
  document.getElementById('spend-remaining').textContent = totals.total <= totals.threshold ?
    RECAPSpend.dollars(totals.remaining) + ' until the waiver threshold' :
    'Above ' + RECAPSpend.dollars(totals.threshold) + ': the full quarter is billable';
  document.getElementById('spend-breakdown').textContent =
    'Receipts ' + RECAPSpend.dollars(totals.confirmed) +
    ' · Estimates ' + RECAPSpend.dollars(totals.estimated) +
    ' · Other ' + RECAPSpend.dollars(totals.other) +
    ' · Unresolved ' + totals.unresolved;
  if (refreshAdjustment) document.getElementById('spend-adjustment').value = (totals.other / 100).toFixed(2);
  const warning = RECAPSpend.endOfQuarterState(items[RECAPSpend.KEY],
    items[RECAPSpend.ADJUSTMENTS_KEY] || {});
  const visible = (items.options || {}).quarterly_spend_reminders !== false && warning.active;
  document.getElementById('spend-warning').classList.toggle('d-none', !visible);
  if (visible) {
    const hours = Math.ceil(warning.msLeft / (60 * 60 * 1000));
    document.getElementById('spend-warning-details').textContent =
      RECAPSpend.dollars(warning.remaining) +
      ' below the ' + RECAPSpend.dollars(totals.threshold) +
      ' quarterly PACER waiver threshold with about ' +
      hours + ' hours left. No documents of your own to retrieve? ' +
      'Help fulfill a request from the RECAP community.';
  }
}
export function initializeSpending() {
  const input = document.getElementById('spend-adjustment');
  const save = document.getElementById('spend-adjustment-save');
  const status = document.getElementById('spend-save-status');
  input.addEventListener('input', () => { status.textContent = ''; });
  save.addEventListener('click', async () => {
    if (!input.reportValidity()) return;
    save.disabled = true;
    status.textContent = '';
    try {
      const saved = await chrome.storage.local.get(RECAPSpend.ADJUSTMENTS_KEY);
      const adjustments = saved[RECAPSpend.ADJUSTMENTS_KEY] || {};
      adjustments[RECAPSpend.quarter()] = Math.round(input.valueAsNumber * 100);
      await chrome.storage.local.set({[RECAPSpend.ADJUSTMENTS_KEY]: adjustments});
      await renderSpending();
      status.textContent = 'Saved.';
    } catch {
      status.textContent = 'Could not save. Try again.';
    } finally {
      save.disabled = false;
    }
  });
  void renderSpending();
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes[RECAPSpend.KEY] || changes[RECAPSpend.ADJUSTMENTS_KEY] || changes.options)
      void renderSpending(Boolean(changes[RECAPSpend.ADJUSTMENTS_KEY]));
  });
}
