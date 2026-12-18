# Testing the extension

The extension features a number of unit tests written in
[Jasmine](http://jasmine.github.io/). There are a few steps necessary to run
them.

## Running the tests

Install [Node.js and npm](https://nodejs.org/) and run these commands from the repository root:

```sh
npm install
npm test
```

The project installs Karma locally. `npm test` runs the Jasmine suite once
with the default headless Chromium launcher.

If Puppeteer's Chromium is unavailable, choose an installed Chromium-based
browser by setting `PUPPETEER_EXECUTABLE_PATH` to its executable before running
`npm test`.

## Watch mode

Run `node_modules/.bin/karma start` to rerun tests when files change.

## Adding additional browsers/launchers

It shouldn't be too hard to add additional browsers/launchers. Simply:

0. `npm install --save-dev karma-somebrowser-launcher`
0. Add the new launcher to the plugins section of `karma.conf.js`
0. Run `node_modules/.bin/karma start --browsers SomeBrowser`
