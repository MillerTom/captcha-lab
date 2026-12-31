// WebdriverIO test runner. BROWSER = chrome | chromium | firefox | firefox-nightly | iztok | safari.
import { join } from 'node:path';

export const browserName = process.env.BROWSER ?? 'chrome';

const chromeArgs = ['--headless=new', '--enable-unsafe-extension-debugging', '--remote-debugging-pipe'];
const capabilities: Record<string, WebdriverIO.Capabilities> = {
  // The Google Chrome already on the machine.
  chrome: {
    browserName: 'chrome',
    'goog:chromeOptions': {
      binary: process.platform === 'linux' ? '/usr/bin/google-chrome' : '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      args: chromeArgs,
    },
  },
  // WebdriverIO downloads these two at the pinned versions.
  chromium: { browserName: 'chrome', browserVersion: '159.0.8154.112', 'goog:chromeOptions': { args: chromeArgs } },
  firefox: { browserName: 'firefox', browserVersion: 'stable_162.0.2', 'moz:firefoxOptions': { args: ['-headless'] } },
  // Iztok is built on Firefox Nightly, so CI tests Nightly; `iztok` uses the copy installed on this Mac.
  'firefox-nightly': { browserName: 'firefox', browserVersion: 'latest', 'moz:firefoxOptions': { args: ['-headless'] } },
  iztok: { browserName: 'firefox', 'moz:firefoxOptions': { binary: process.env.IZTOK_BINARY ?? '/Applications/Iztok.app/Contents/MacOS/firefox', args: ['-headless'] } },
  safari: { browserName: 'safari' },
};

export const config: WebdriverIO.Config = {
  runner: 'local',
  specs: ['./specs/*.e2e.ts'],
  maxInstances: 1,
  capabilities: [capabilities[browserName]!],
  logLevel: 'warn',
  framework: 'mocha',
  mochaOpts: { timeout: 180_000 },
  reporters: ['spec', ['junit', { outputDir: join(import.meta.dirname, '../reports'), outputFileFormat: ({ cid }: { cid: string }) => `e2e-${browserName}-${cid}.xml` }]],
};
