# Chrome smoke test, 2026-12-30

Headless Google Chrome 159, throwaway profile, no-build targets only. 'Loads' does not mean it solves anything.

| Entry | Commit | Result |
|---|---|---|
| deathbycaptcha-chrome | 904137fad7ad | loads, background running |
| deathbycaptcha-firefox | 53d9784076dd | failed: error: Chrome refused the extension: "Cannot install extension because it uses an unsupported manifest version." |
| hellproxy | f14557983003 | loads, background running |
| captcha-solver-ex | a3b458bde46c | loads, background running |
| turnstile-solver | 316be23ebf56 | loads, background running |
| capguru | 28f484338806 | loads, background running |
| nevercaptcha | 295750a81c0f | loads, background running |
| auto-captcha-llm | 61c8342ccafc | loads, background running |
| outcaptcha | ae35d9a0552e | failed: error: Chrome refused the extension: "Cannot install extension because it uses an unsupported manifest version." |
| ikaptchasolve | 737898d39d3e | loads, background running |
| descaptcha | 0c08cfcbe294 | loads, background running |
| hyper-captcha-solver | 747fc03a6f89 | loads, background running |
| icemellow-captchasolver | 8643022cba4e | loads, background running |
| qim-recaptcha | 812e16cb795a | loads, background running |
| tertuyul-shortlink | df3a2e0c29d5 | loads, background running |
| sadcaptcha-tiktok | 63ac79252ee1 | loads, background running |
| sadcaptcha-temu | f3fcc5908de2 | loads, background running |
| sadcaptcha-shein | c7b7b9c43a72 | loads, has no background |
| sadcaptcha-geetest | e7fb1ceb5456 | loads, has no background |
| sadcaptcha-sports-betting | 8cf951c78c1e | loads, background running |
