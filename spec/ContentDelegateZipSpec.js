describe('The ContentDelegate class', () => {
  const tabId = 1234;
  const districtCourtURI = 'https://ecf.dcd.uscourts.gov';
  const zipPreDownloadPath =
    '/cgi-bin/show_multidocs.pl?caseid=178502&arr_de_seq_nums=5&magic_num=&pdf_header=&hdr=&pdf_toggle_possible=&zipit=1';
  const zipPreDownloadUrl = districtCourtURI.concat(zipPreDownloadPath);
  const expectedOnclick =
    "parent.location='/cgi-bin/show_multidocs.pl?caseid=178502&arr_de_seq_nums=5&magic_num=&pdf_header=&hdr=&pdf_toggle_possible=&zipit=1&caseid=178502&zipit=1&magic_num=&arr_de_seq_nums=5&got_warning=&create_roa=&create_appendix=&bates_format=&dkt=&got_receipt=1'";
  const appendixOnClickUrl =
    "parent.location='/cgi-bin/show_multidocs.pl?caseid=44812&pdf_header=1&pdf_toggle_possible=1&caseid=44812&zipit=2&magic_num=&arr_de_seq_nums=13&got_warning=&create_roa=1&create_appendix=1&bates_format=_lt_pagenum_gt_&restricted_entries=on&sealed_entries=on&dkt=a3771446998&got_receipt=1'";
  const eventUrl =
    '/cgi-bin/show_multidocs.pl?caseid=178502&arr_de_seq_nums=5&magic_num=&pdf_header=&hdr=&pdf_toggle_possible=&zipit=1&caseid=178502&zipit=1&magic_num=&arr_de_seq_nums=5&got_warning=&create_roa=&create_appendix=&bates_format=&dkt=&got_receipt=1';

  // A stored ZIP with one small 146-0.pdf entry.
  const archive = Uint8Array.from(atob(
    'UEsDBBQAAAAAAC5Anl2iulnpCAAAAAgAAAAJAAAAMTQ2LTAucGRmJVBERi0xLjRQSwECFAAUAAAAAAAu' +
    'QJ5dorpZ6QgAAAAIAAAACQAAAAAAAAAAAAAAgAEAAAAAMTQ2LTAucGRmUEsFBgAAAAABAAEANwAAAC8AAAAAAA=='
  ), char => char.charCodeAt(0));
  const endpoint = '/cgi-bin/show_multidocs.pl';
  const texas = endpoint + '?caseid=1172783322&zipit=1&arr_de_seq_nums=146&got_receipt=1';
  const bankruptcy = endpoint + '?caseid=531591&zipit=1&arr_de_seq_nums=28,29&got_receipt=1';
  const temp = '/cgi-bin/show_temp.pl?file=12345&magic_num=789';
  const receipt = (onclick, metadata = '') => `
    <form method="post" action="${endpoint}">
      <table><tr><td>Transaction Receipt</td></tr>${metadata}</table>
      <input type="button" value="Download Documents" onclick="${onclick}">
    </form>`;
  const zip = (type = 'application/zip') => new Response(new Blob([archive], { type }));

  let container, options, stored, requests, clicks, complete, previousChrome;
  let previousFetch, previousNotifier, previousQuery, previousGet;
  beforeEach(() => {
    // Other suites replace these DOM methods with receipt-specific stubs.
    previousQuery = document.querySelector;
    previousGet = document.getElementById;
    document.querySelector = Document.prototype.querySelector;
    document.getElementById = id => {
      if (id === 'cmecfMainContent') return container;
      return container.querySelector('#' + id);
    };
    previousFetch = dispatchBackgroundFetch;
    previousNotifier = dispatchBackgroundNotifier;
    container = document.createElement('div');
    container.id = 'cmecfMainContent';
    document.body.prepend(container);
    options = { recap_enabled: true, ia_style_filenames: true };
    stored = { docsToCases: { '034031424909': '531591' } };
    previousChrome = window.chrome;
    window.chrome = {
      runtime: { getURL: () => 'data:,' },
      storage: { local: {
        get: (key, cb) => cb({ options, [tabId]: stored }),
        set: jasmine.createSpy('set').and.callFake((data, cb) => {
          stored = data[tabId];
          cb();
        }),
      } },
    };
    requests = spyOn(window, 'fetch').and.callFake(() => Promise.reject(Error('Unexpected request')));
    dispatchBackgroundFetch = jasmine.createSpy('dispatchBackgroundFetch').and.resolveTo({});
    dispatchBackgroundNotifier = jasmine.createSpy('dispatchBackgroundNotifier').and.resolveTo({});
    spyOn(PACER, 'hasFilingCookie').and.returnValue(false);
    spyOn(history, 'pushState');
    spyOn(URL, 'createObjectURL').and.returnValue('blob:offline-zip');
    clicks = [];
    spyOn(HTMLAnchorElement.prototype, 'click').and.callFake(function () {
      clicks.push([this.href, this.download]);
    });
    complete = [];
    const submit = ContentDelegate.prototype.onDownloadAllSubmit;
    spyOn(ContentDelegate.prototype, 'onDownloadAllSubmit').and.callFake(function (event) {
      complete.push(submit.call(this, event));
    });
  });

  afterEach(() => {
    document.querySelector = previousQuery;
    document.getElementById = previousGet;
    dispatchBackgroundFetch = previousFetch;
    dispatchBackgroundNotifier = previousNotifier;
    container.remove();
    window.chrome = previousChrome;
  });

  function install(court, html) {
    container.innerHTML = html;
    const delegate = new ContentDelegate(tabId, zipPreDownloadUrl, zipPreDownloadPath, court);
    delegate.handleZipFilePageView();
    return delegate;
  }

  async function checkDownload(filename, paths) {
    await Promise.all(complete);
    expect(requests.calls.allArgs().map(([url]) => url.href))
      .toEqual(paths.map(path => new URL(path, location.href).href));
    expect(clicks).toEqual([['blob:offline-zip', filename]]);
    const blob = URL.createObjectURL.calls.first().args[0];
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(archive);
    expect(history.pushState).toHaveBeenCalledTimes(1);
  }

  it('uses the clicked district receipt URL once, even with a second click in flight', async () => {
    requests.and.resolveTo(zip());
    install('dcd', receipt(expectedOnclick) +
      receipt("window.location.href = '" + eventUrl + "&token=bottom'") +
      '<input type="hidden" name="caseid" value="178502">');
    const buttons = container.querySelectorAll('button');
    expect(buttons.length).toBe(2);
    buttons[1].click();
    buttons[0].click();
    await checkDownload('gov.uscourts.dcd.178502.zip', [eventUrl + '&token=bottom']);
    expect(stored.docsToCases['034031424909']).toBe('531591');
    expect(stored.zip_blob).toBe(await blobToDataURL(new Blob([archive], { type: 'application/zip' })));
    expect(dispatchBackgroundFetch).toHaveBeenCalledOnceWith({
      action: 'upload',
      data: { court: 'dcd', pacer_case_id: '178502', upload_type: 'ZIP', document: true },
    });
    expect(dispatchBackgroundNotifier).toHaveBeenCalledTimes(1);
  });

  for (const failure of ['rejection', 'error', 'detail', 'empty']) {
    it('saves the Texas iframe ZIP despite upload ' + failure, async () => {
      options = { recap_enabled: true, lawyer_style_filenames: true };
      const metadata = '<tr><td>Description:</td><td>Image146-0</td></tr>' +
        '<tr><td>Case Number:</td><td>6:24-cv-00197-CRW</td></tr>';
      install('txwd', receipt("parent.location='" + texas + "'", metadata));
      requests.and.returnValues(
        Promise.resolve(new Response('<iframe src="/notice"></iframe><iframe src="' +
          temp.replace('&', '&amp;') + '"></iframe>')),
        Promise.resolve(zip('application/x-zip-compressed'))
      );
      if (failure === 'rejection') dispatchBackgroundFetch.and.rejectWith(Error('offline'));
      else dispatchBackgroundFetch.and.resolveTo(failure === 'empty' ? null : { [failure]: 'failed' });
      container.querySelector('button').click();
      await checkDownload('W.D.Tex._6:24-cv-00197-CRW_146.zip', [texas, temp]);
      expect(dispatchBackgroundFetch).toHaveBeenCalledTimes(1);
      expect(dispatchBackgroundNotifier).not.toHaveBeenCalled();
      expect(container.textContent).toContain('could not confirm the upload');
    });
  }

  for (const [name, html] of [
    ['link', '<a href="show_temp.pl?file=12345&amp;magic_num=789">Download</a>'],
    ['script', '<script>location.href="' + temp + '"</script>'],
  ]) {
    it('saves a bankruptcy temporary ' + name + ' with incomplete metadata and uploads disabled', async () => {
      options = { recap_enabled: false, lawyer_style_filenames: true };
      install('canb', receipt("location='" + bankruptcy + "'", '<tr><td>Image 28-0</td></tr>'));
      requests.and.returnValues(Promise.resolve(new Response(html)), Promise.resolve(zip('application/octet-stream')));
      container.querySelector('button').click();
      await checkDownload('531591.zip', [bankruptcy, temp]);
      expect(chrome.storage.local.set).not.toHaveBeenCalled();
      expect(dispatchBackgroundFetch).not.toHaveBeenCalled();
    });
  }

  it('keeps a sealed bankruptcy archive local', async () => {
    requests.and.resolveTo(zip());
    install('canb', receipt("location='" + bankruptcy + "'", '<tr><td><b>SEALED</b></td></tr>'));
    container.querySelector('button').click();
    await checkDownload('gov.uscourts.canb.531591.zip', [bankruptcy]);
    expect(chrome.storage.local.set).not.toHaveBeenCalled();
    expect(dispatchBackgroundFetch).not.toHaveBeenCalled();
  });

  it('adds only one optional filer control beside the PACER download', async () => {
    PACER.hasFilingCookie.and.returnValue(true);
    requests.and.resolveTo(zip());
    const delegate = install('canb', receipt("location='" + bankruptcy + "'").replace('</form>',
      '<input type="button" value="Cancel"></form>'));
    delegate.handleZipFilePageView();
    expect(container.querySelectorAll('input[type=button]').length).toBe(3);
    expect(container.querySelector('input').getAttribute('onclick')).toContain(bankruptcy);
    container.querySelector('.recap-bttn-for-filers').click();
    await checkDownload('gov.uscourts.canb.531591.zip', [bankruptcy]);
  });

  for (const [court, action] of [['ca9', expectedOnclick], ['dcd', appendixOnClickUrl]]) {
    it('leaves the native ' + court + ' receipt action intact', () => {
      install(court, receipt(action));
      const input = container.querySelector('input');
      expect(input.getAttribute('onclick')).toBe(action);
      expect(input.disabled).toBeFalse();
      expect(container.querySelector('button')).toBeNull();
      // Substitute the verified navigation handler before clicking to keep PACER offline.
      input.onclick = jasmine.createSpy('native navigation');
      input.click();
      expect(input.onclick).toHaveBeenCalledTimes(1);
      expect(requests).not.toHaveBeenCalled();
      expect(clicks).toEqual([]);
    });
  }

  it('leaves unsupported buttons alone and uses the default filename for a valid receipt', async () => {
    options = { recap_enabled: false };
    requests.and.resolveTo(zip());
    install('dcd', receipt("location='https://example.org" + eventUrl + "'") +
      receipt("location='http://['") + receipt(appendixOnClickUrl) + receipt(expectedOnclick));
    expect(container.querySelectorAll('input').length).toBe(3);
    expect(container.querySelectorAll('button').length).toBe(1);
    container.querySelector('button').click();
    await checkDownload('178502.zip', [eventUrl]);
  });

  it('ignores unrelated messages even when they contain the receipt URL', async () => {
    install('dcd', receipt(expectedOnclick));
    for (const data of [null, 'download', { id: eventUrl }, { type: 'download', id: eventUrl }]) {
      window.postMessage(data, '*');
    }
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(complete).toEqual([]);
    expect(requests).not.toHaveBeenCalled();
    expect(clicks).toEqual([]);
  });

  it('rejects foreign temporary links and non-ZIP binary responses', async () => {
    install('dcd', receipt(expectedOnclick));
    requests.and.returnValues(
      Promise.resolve(new Response('<iframe src="https://example.org/archive.zip"></iframe>')),
      Promise.resolve(new Response('login', { headers: { 'Content-Type': 'application/octet-stream' } }))
    );
    const button = container.querySelector('button');
    button.click();
    await complete[0];
    button.click();
    await complete[1];
    expect(requests).toHaveBeenCalledTimes(2);
    expect(container.querySelectorAll('#loading-message').length).toBe(1);
    expect(clicks).toEqual([]);
    expect(dispatchBackgroundFetch).not.toHaveBeenCalled();
  });
});
