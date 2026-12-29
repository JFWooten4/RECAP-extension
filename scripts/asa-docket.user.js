// ==UserScript==
// @name         ASA v. SEC — retrieve missing PACER filings
// @namespace    local.recap
// @version      1.0
// @match        https://www.courtlistener.com/docket/72737572/*
// @match        https://ecf.ca11.uscourts.gov/n/beam/servlet/TransportRoom*
// @match        https://ecf.ca11.uscourts.gov/docs1/*
// @grant        GM_getTab
// @grant        GM_saveTab
// @grant        GM_registerMenuCommand
// @grant        unsafeWindow
// @run-at       document-idle
// ==/UserScript==

// Run from the userscript menu on the docket. Uses the existing RECAP
// extension and signed-in PACER session. No spending limit or retries.
(async () => {
  const docket = 'https://www.courtlistener.com/docket/72737572/american-securities-association-v-united-states-securities-and-exchange/';
  const pacer = 'https://ecf.ca11.uscourts.gov';
  const caseId = '95370';
  const caseNumber = '26-10936';
  const tab = await new Promise(resolve => GM_getTab(resolve));
  const save = () => GM_saveTab(tab);
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
  const cleanId = id => id.slice(0, 3) + '0' + id.slice(4);
  const money = cents => '$' + (cents / 100).toFixed(2);
  let run = tab.asa;

  function report(message) {
    console.info('ASA docket:', message);
    const banner = document.getElementById('asa-progress') || document.createElement('div');
    banner.id = 'asa-progress';
    banner.style.cssText = 'position:fixed;bottom:0;left:0;z-index:99999;background:#133556;color:white;padding:12px;font:14px sans-serif';
    banner.textContent = message;
    document.body.append(banner);
  }

  function stop(reason) {
    const total = run ? money(run.cents) : '$0.00';
    delete tab.asa;
    save();
    run = null;
    report(reason + ' Submitted charges: ' + total);
  }

  // Read all pages without changing the user's docket filters. Keep the
  // source page for each link so the refreshed listing can verify the upload.
  async function scan() {
    const queue = [];
    const seen = new Set();
    const pages = new Set();
    let url = docket + '?order_by=desc';
    while (url) {
      if (pages.has(url)) throw Error('Docket pagination loop');
      pages.add(url);
      const response = await fetch(url, { cache: 'no-store' });
      if (!response.ok) throw Error('CourtListener returned ' + response.status);
      const page = new DOMParser().parseFromString(await response.text(), 'text/html');
      if (!page.body.textContent.includes(caseNumber)) throw Error('Unexpected docket');
      for (const link of page.querySelectorAll('a[href]')) {
        if (link.textContent.trim() !== 'Buy on PACER') continue;
        const target = new URL(link.getAttribute('href'), url);
        const id = target.pathname.match(/^\/docs1\/(\d{11,12})$/)?.[1];
        if (target.origin !== pacer || !id || target.searchParams.get('caseId') !== caseId) {
          throw Error('Unrecognized PACER link');
        }
        const key = cleanId(id);
        if (seen.has(key)) continue;
        seen.add(key);
        queue.push({ id: key, href: target.href });
      }
      const next = [...page.querySelectorAll('a[href]')].find(a =>
        a.rel === 'next' || /^(next|next page|›|»|→)$/i.test(a.textContent.trim()) ||
        /next/i.test(a.getAttribute('aria-label') || '') ||
        (a.getAttribute('href').includes('page=') &&
          new URL(a.getAttribute('href'), url).searchParams.get('page') === String(pages.size + 1)));
      const number = page.body.textContent.match(/page\s+(\d+)\s+of\s+(\d+)/i);
      if (number && +number[1] < +number[2] && !next) throw Error('Missing next-page link');
      url = next ? new URL(next.getAttribute('href'), url).href : null;
      if (url && !url.startsWith(docket + '?')) throw Error('Unexpected pagination target');
    }
    return queue;
  }

  function advance() {
    if (!run.queue.length) return stop('Completed ' + run.count + ' retrievals.');
    run.phase = 'receipt';
    save();
    location.replace(run.queue[0].href);
  }

  async function start() {
    if (run) return;
    run = tab.asa = { phase: 'scan', count: 0, cents: 0 };
    save();
    try {
      run.queue = await scan();
      if (!run) return;
      if (!run.queue.length) return stop('No missing PDFs.');
      if (!confirm('Retrieve ' + run.queue.length + ' missing filings from case ' + caseNumber +
        '? PACER will charge your account without a spending cap. RECAP will share the PDFs publicly.')) {
        return stop('Cancelled.');
      }
      advance();
    } catch (error) {
      stop(error.message);
    }
  }

  async function retrieve() {
    const item = run.queue[0];
    const params = new URLSearchParams(location.search);
    const id = params.get('servlet')?.match(/^ShowDoc\/(\d+)$/)?.[1] || params.get('dls_id');
    if (!id || cleanId(id) !== item.id || params.get('caseId') !== caseId) {
      throw Error('Unexpected PACER document');
    }
    if (document.querySelector('form[name=dktEntry]') ||
        document.body.textContent.includes('Documents are attached to this filing')) {
      const link = [...document.querySelectorAll('a[href]')].find(a =>
        a.origin === pacer && cleanId(a.pathname.split('/').pop()) === item.id);
      if (!link || !link.dataset.attachmentNumber || item.fromMenu) {
        throw Error('Cannot identify the requested attachment');
      }
      item.fromMenu = true;
      save();
      link.click();
      return;
    }
    const form = document.forms.namedItem('AccCharge');
    const button = [...document.querySelectorAll('input,button')].find(node =>
      (node.value || node.textContent).trim() === 'Accept Charges and Retrieve');
    const cells = [...document.querySelectorAll('td,th')].map(cell => cell.textContent.trim());
    const price = cells[cells.indexOf('Cost:') + 1];
    const criteria = cells[cells.indexOf('Search Criteria:') + 1];
    if (!form || !button || !cells.includes('Cost:') || !/^\d+\.\d{2}$/.test(price) ||
        !/^Case: 26-10936, Document: \d+(?:-\d+)?$/.test(criteria)) {
      throw Error('Expected a single PDF receipt');
    }
    const header = document.querySelector('input[type=checkbox][name^=incPdfHeader], #showPdfHeader');
    if (header && !header.checked) header.click();
    // Wait for RECAP's form interception before accepting a charge.
    for (let i = 0; i < 100; i++) {
      if (!run) return;
      if (document.querySelector('.recap-banner a[href^="https://storage.courtlistener.com/"]')) {
        run.queue.shift();
        return advance();
      }
      if (String(unsafeWindow.HTMLFormElement.prototype.submit).includes('postMessage')) break;
      await delay(100);
    }
    if (!String(unsafeWindow.HTMLFormElement.prototype.submit).includes('postMessage')) {
      throw Error('RECAP did not initialize');
    }
    const number = criteria.match(/Document: (\d+)/)[1];
    item.page = docket + '?entry_gte=' + number + '&entry_lte=' + number;
    run.phase = 'submitted';
    run.cents += Math.round(Number(price) * 100);
    save(); // Never submit the same receipt again after a reload.
    report(criteria + ' — ' + money(run.cents) + ' submitted');
    button.click();
    for (let i = 0; i < 600; i++) {
      if (!run) return;
      if (document.querySelector('#recap-download') ||
          (!form.isConnected && document.querySelector('iframe[src^="about:blank"]'))) {
        run.phase = 'verify';
        save();
        await delay(2000);
        if (run) location.replace(item.page);
        return;
      }
      await delay(100);
    }
    throw Error('Download could not be verified. Check PACER before restarting.');
  }

  async function verify() {
    const item = run.queue[0];
    for (let attempt = 0; attempt < 20; attempt++) {
      if (!run) return;
      const response = await fetch(item.page, { cache: 'no-store' });
      const page = new DOMParser().parseFromString(await response.text(), 'text/html');
      const links = [...page.querySelectorAll('a[href]')];
      const pending = links.some(a => {
        const id = a.getAttribute('href').match(/\/docs1\/(\d+)/)?.[1];
        return id && cleanId(id) === item.id;
      });
      if (response.ok && page.body.textContent.includes(caseNumber) && !pending &&
          page.body.textContent.includes('Download PDF')) {
        run.count++;
        run.queue.shift();
        return advance();
      }
      await delay(3000);
    }
    throw Error('CourtListener has not confirmed the upload. Check the docket before restarting.');
  }

  GM_registerMenuCommand('Stop ASA retrieval', () => stop('Stopped.'));
  if (!run) {
    if (location.href.startsWith(docket)) GM_registerMenuCommand('Retrieve full ASA docket (uncapped)', start);
    return;
  }
  try {
    if (run.phase === 'receipt' && location.origin === pacer) await retrieve();
    else if (run.phase === 'verify' && location.href.startsWith(docket)) await verify();
    else stop('Unexpected navigation. Check the last charge before restarting.');
  } catch (error) {
    stop(error.message);
  }
})();
