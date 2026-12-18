describe('Reading the PACER receipt preference', function () {
  let helpers;
  let toolbar;
  let originalChrome;
  let chromeMock;
  const asbestosCourt = 'https://ecf.ohndad.ohnd.uscourts.gov';

  beforeAll(async function () {
    helpers = await import('/base/src/utils/url_and_cookie_helpers.js');
    toolbar = await import('/base/src/utils/toolbar_button.js');
  });

  beforeEach(function () {
    originalChrome = window.chrome;
    chromeMock = {
      action: {
        setBadgeText: jasmine.createSpy('setBadgeText'),
        setTitle: jasmine.createSpy('setTitle'),
        setIcon: jasmine.createSpy('setIcon'),
      },
      cookies: { get: jasmine.createSpy('cookies.get') },
      runtime: {},
      storage: {
        local: {
          get: function (key, callback) {
            callback({ options: { dismiss_news_badge: true, recap_enabled: true } });
          },
        },
      },
    };
    window.chrome = chromeMock;
  });

  afterEach(function () {
    window.chrome = originalChrome;
  });

  it('reads PacerPref on the exact official asbestos CM/ECF host', function () {
    const url = asbestosCourt + '/cgi-bin/login.pl';
    const cookie = { value: 'receipt=N' };
    const result = jasmine.createSpy('callback');
    chromeMock.cookies.get.and.callFake((details, callback) => callback(cookie));
    helpers.readPacerReceiptPreference(url, result);
    expect(helpers.getCourtFromUrl(url)).toBe('ohndad');
    expect(chromeMock.cookies.get).toHaveBeenCalledOnceWith({ url: url, name: 'PacerPref' }, jasmine.any(Function));
    expect(result).toHaveBeenCalledOnceWith(cookie);
    expect(helpers.areTransactionReceiptsDisabled(cookie)).toBeTruthy();
  });

  it('shows the toolbar warning on the asbestos court when receipts are disabled', function () {
    chromeMock.cookies.get.and.callFake((details, callback) => callback({ value: 'receipt=N' }));
    toolbar.updateToolbarButton({ url: asbestosCourt });
    expect(chromeMock.action.setTitle).toHaveBeenCalledOnceWith({
      title: 'RECAP: Receipts are disabled in your PACER settings',
    });
  });

  it('retains ordinary CM/ECF, PACER, audio, and ATRC cookie handling', function () {
    const allowed = [
      'https://ecf.canb.uscourts.gov/',
      'https://pacer.login.uscourts.gov/csologin/login.jsf',
      'https://ecf.canb.audio.uscourts.gov/doc1/000',
      'https://ecf.atrc.uscourts.gov/',
    ];
    for (const url of allowed) {
      helpers.readPacerReceiptPreference(url, function () {});
      expect(chromeMock.cookies.get).toHaveBeenCalledWith({ url: url, name: 'PacerPref' }, jasmine.any(Function));
    }
    expect(chromeMock.cookies.get.calls.count()).toBe(allowed.length);
  });

  it('skips arbitrary nested courts, lookalikes, training, ACMS, and non-PACER tabs', function () {
    const ignored = [
      'https://ecf.madeup.ohnd.uscourts.gov/',
      asbestosCourt + '.example/',
      asbestosCourt + '@example.com/',
      'https://ecf-train.ohnd.uscourts.gov/',
      'https://ca9-showdoc.azurewebsites.us/',
      'https://ca9-showdocservices.azurewebsites.us/',
      'https://ca9-portal.powerappsportals.us/',
      'https://ca9.fedcourts.us/',
      'https://pcl.uscourts.gov/search',
      'https://www.courtlistener.com/',
      'chrome://extensions/',
      undefined,
    ];
    for (const url of ignored) {
      const result = jasmine.createSpy('callback');
      helpers.readPacerReceiptPreference(url, result);
      expect(result).toHaveBeenCalledOnceWith(null);
    }
    expect(chromeMock.cookies.get).not.toHaveBeenCalled();
  });

  it('treats withheld host permission as an unavailable cookie', function () {
    const result = jasmine.createSpy('callback');
    chromeMock.cookies.get.and.callFake((details, callback) => {
      let lastErrorRead = false;
      Object.defineProperty(chromeMock.runtime, 'lastError', {
        get: function () {
          lastErrorRead = true;
          return { message: 'No host permissions for cookies.' };
        },
      });
      callback(undefined);
      expect(lastErrorRead).toBeTrue();
    });
    helpers.readPacerReceiptPreference(asbestosCourt, result);
    expect(result).toHaveBeenCalledOnceWith(null);
  });
});
