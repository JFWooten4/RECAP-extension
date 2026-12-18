describe('PACER quarterly spending tracker', () => {
  it('uses calendar quarters instead of account anniversaries', () => {
    expect(RECAPSpend.quarter('2026-03-31T12:00:00')).toBe('2026-Q1');
    expect(RECAPSpend.quarter('2026-04-01T12:00:00')).toBe('2026-Q2');
    expect(RECAPSpend.quarter('2026-12-31T12:00:00')).toBe('2026-Q4');
  });
  it('extracts an itemized receipt and avoids the ZIP-wide page cap', () => {
    const d = document.createElement('div');
    d.innerHTML = '<table><tr><th>Document</th><th>Cost</th></tr>' +
      '<tr><td>1</td><td>$3.00</td></tr><tr><td>2</td><td>$1.40</td></tr></table>';
    expect(RECAPSpend.receipt(d)).toBe(440);
  });
  it('prefers explicit total cost to adding itemized charges twice', () => {
    const d = document.createElement('div');
    d.innerHTML = '<table><tr><th>Cost</th></tr><tr><td>$2.00</td></tr>' +
      '<tr><td>Total $2.00</td></tr></table>';
    expect(RECAPSpend.receipt(d)).toBe(200);
  });
  it('applies the PDF cap per document, without capping transcripts', () => {
    expect(RECAPSpend.pagesToCents(60)).toBe(300);
    expect(RECAPSpend.pagesToCents(60, false)).toBe(600);
    expect(RECAPSpend.pagesToCents(0)).toBe(null);
  });
  it('estimates audio costs when the receipt has no charge', async () => {
    expect(await RECAPSpend.calculate({kind: 'audio'}))
      .toEqual({cents: 240, source: 'estimated'});
  });
  it('never invents a cost when PDF and ZIP page counts are unavailable', async () => {
    expect(await RECAPSpend.calculate({kind: 'zip'}))
      .toEqual({cents: null, source: 'unresolved'});
  });
  it('rolls over while retaining historical entries and adjustments', () => {
    const ledger = [{when: '2026-06-30T12:00:00', cents: 200, source: 'receipt'},
      {when: '2026-07-01T12:00:00', cents: 300, source: 'estimated'}];
    expect(RECAPSpend.summary(ledger, '2026-Q2', {'2026-Q2': 200}).total).toBe(400);
    expect(RECAPSpend.summary(ledger, '2026-Q3').total).toBe(300);
  });
  it('deduplicates a repeated event but retains actual separate purchases', async () => {
    const map = {};
    const storage = {get: async k => ({[k]: map[k]}),
      set: async v => Object.assign(map, v)};
    const base = {when: '2026-10-26T20:00:00Z', kind: 'pdf',
      court: 'dcd', cents: 100, source: 'receipt'};
    expect(await RECAPSpend.record(storage, {...base, id: 'one'})).toBe(true);
    expect(await RECAPSpend.record(storage, {...base, id: 'one'})).toBe(false);
    expect(await RECAPSpend.record(storage, {...base, id: 'two'})).toBe(true);
    expect(RECAPSpend.summary(map[RECAPSpend.KEY], '2026-Q4').total).toBe(200);
  });
});

describe('Quarter-end PACER reminder', () => {
  const ledger = [{when: '2026-12-15T12:00:00Z', cents: 1950, source: 'receipt'}];
  it('finds Eastern quarter boundaries on either side of daylight-saving time', () => {
    expect(RECAPSpend.nextQuarterStart('2026-12-15T12:00:00Z').toISOString())
      .toBe('2027-01-01T05:00:00.000Z');
    expect(RECAPSpend.nextQuarterStart('2026-03-29T12:00:00Z').toISOString())
      .toBe('2026-04-01T04:00:00.000Z');
  });
  it('waits until strictly fewer than 72 hours remain', () => {
    const state = RECAPSpend.endOfQuarterState(ledger, {}, '2026-12-29T05:00:00Z');
    expect(state.active).toBe(false);
    expect(state.remaining).toBe(1050);
  });
  it('warns below the waiver threshold in the final 72 hours', () => {
    const state = RECAPSpend.endOfQuarterState(ledger, {}, '2026-12-29T05:01:00Z');
    expect(state.active).toBe(true);
    expect(state.remaining).toBe(1050);
  });
  it('stops warning when there is no remaining waiver room', () => {
    const state = RECAPSpend.endOfQuarterState(ledger, {'2026-Q4': 1050},
      '2026-12-30T20:00:00Z');
    expect(state.active).toBe(false);
  });
  it('resets the warning at the new quarter without deleting past history', () => {
    const state = RECAPSpend.endOfQuarterState(ledger, {},
      '2027-01-01T05:00:00Z');
    expect(state.active).toBe(false);
    expect(state.quarter).toBe('2027-Q1');
  });
});

describe('The 2027 PACER pricing update', () => {
  it('retains the $30 waiver for all 2026 quarters', () => {
    expect(RECAPSpend.thresholdForQuarter('2026-Q4')).toBe(3000);
    expect(RECAPSpend.summary([], '2026-Q4').threshold).toBe(3000);
  });
  it('raises the waiver to $40 starting 2027 Q1', () => {
    expect(RECAPSpend.thresholdForQuarter('2027-Q1')).toBe(4000);
    expect(RECAPSpend.summary([], '2027-Q1').remaining).toBe(4000);
  });
  it('prices each PDF page at 12 cents beginning January 1, 2027', () => {
    expect(RECAPSpend.pagesToCents(5, true, '2026-12-31T20:00:00Z')).toBe(50);
    expect(RECAPSpend.pagesToCents(5, true, '2027-01-01T15:00:00Z')).toBe(60);
    expect(RECAPSpend.pagesToCents(40, true, '2027-01-01T15:00:00Z')).toBe(360);
    expect(RECAPSpend.pagesToCents(40, false, '2027-01-01T15:00:00Z')).toBe(480);
  });
});

describe('Page-only PACER receipts', () => {
  beforeEach(() => jasmine.clock().install());
  afterEach(() => jasmine.clock().uninstall());

  for (const [date, capped, uncapped] of [
    ['2026-12-31T20:00:00Z', 300, 400],
    ['2027-01-01T15:00:00Z', 360, 480],
  ]) {
    it('estimates a known transcript without the PDF cap at ' + date, async () => {
      jasmine.clock().mockDate(new Date(date));
      const root = document.createElement('div');
      root.innerHTML = '<table><tr><th>Billable Pages</th><td>40</td></tr></table>';
      expect(await RECAPSpend.calculate({root, transcript: true}))
        .toEqual({cents: uncapped, source: 'estimated'});
      expect(await RECAPSpend.calculate({root}))
        .toEqual({cents: capped, source: 'estimated'});

      root.querySelector('tbody').insertAdjacentHTML('beforeend',
        '<tr><th>Billable Pages</th><td>40</td></tr>');
      expect(await RECAPSpend.calculate({root, kind: 'zip', transcript: true}))
        .toEqual({cents: 2 * capped, source: 'estimated'});

      root.querySelector('tbody').insertAdjacentHTML('beforeend',
        '<tr><th>Amount due</th><td>$4.21</td></tr>');
      expect(await RECAPSpend.calculate({root, transcript: true}))
        .toEqual({cents: 421, source: 'receipt'});
      expect(await RECAPSpend.calculate({root}))
        .toEqual({cents: 421, source: 'receipt'});
    });
  }
});

describe('Spend tracker receipt and retry safety', () => {
  it('uses the exact bare cost on a district court document confirmation', async () => {
    const page = document.createElement('div');
    page.innerHTML = '<table><tr><th colspan="4"><font>Transaction Receipt</font></th></tr>' +
      '<tr><th>Description:</th><td>Image211-0</td><th>Case Number:</th><td>Synthetic</td></tr>' +
      '<tr><th>Billable Pages:</th><td>5</td><th>Cost:</th><td>0.50</td></tr></table>';
    expect(await RECAPSpend.calculate({root: page, pages: 10}))
      .toEqual({cents: 50, source: 'receipt'});
    page.querySelector('tr:last-child td:last-child').textContent = '0.00';
    expect(await RECAPSpend.calculate({root: page, pages: 10}))
      .toEqual({cents: 0, source: 'receipt'});
    page.querySelector('font').textContent = 'Document details';
    expect(RECAPSpend.receipt(page)).toBeNull();
  });

  it('uses the final amount due, including zero, ahead of a document subtotal', () => {
    const receipt = document.createElement('div');
    receipt.innerHTML = '<table><tr><td>Total cost of documents</td><td>$3.00</td></tr>' +
      '<tr><td>Amount due</td><td>$0.00</td></tr></table>';
    expect(RECAPSpend.receipt(receipt)).toBe(0);
    receipt.querySelector('tr:last-child td:last-child').textContent = '$4.50';
    expect(RECAPSpend.receipt(receipt)).toBe(450);
  });

  it('rejects partial, negative or malformed amounts instead of rounding them', async () => {
    for (const value of ['$1.234', '1,00', '-2.00', '1e3', '  ']) {
      expect(await RECAPSpend.calculate({explicitCost: value}))
        .toEqual({cents: null, source: 'unresolved'});
    }
    expect(RECAPSpend.money('-$1.20')).toBe(null);
    expect(RECAPSpend.money('$1,234.50')).toBe(123450);
  });

  it('lets the download continue if the receipt parser is unavailable', async () => {
    const broken = {querySelectorAll() { throw Error('missing synthetic receipt'); }};
    expect(await RECAPSpend.capture(broken)).toBeUndefined();
  });

  it('rejects a non-opaque ledger identifier', async () => {
    const storage = {get() { throw Error('unexpected storage read'); }};
    await expectAsync(RECAPSpend.record(storage, {
      id: 'some/private/path', when: '2026-10-26T20:00:00Z', kind: 'pdf',
      court: 'dcd', cents: 0, source: 'receipt',
    })).toBeRejectedWithError('Invalid PACER transaction');
  });
});
