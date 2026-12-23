# GroupKit

[![Check GroupKit](https://github.com/peisili/GroupKit/actions/workflows/verify.yml/badge.svg)](https://github.com/peisili/GroupKit/actions/workflows/verify.yml)

[简体中文](README.zh-CN.md) · **[Live demo](https://groupkit-ep0.pages.dev/)**

GroupKit turns a group-chat signup list into complete, fairly allocated groups. Paste the list and it works out who gets which numbered seat, what is still missing, and an image to post back to the chat.

<img src="docs/screenshot.png" alt="GroupKit arranging a sample list" width="480">

## The problem

In a group order, each "car" needs one person for every position (1, 2, 3, 5, 6, 7 and 8 by default). People sign up in free text, such as `Alex 2357`. Some positions are wanted by everyone and others by almost no one. Sorting this by hand is slow, and it is hard to show that the result is fair.

## Features

- Parses free-text signups and flags unclear lines instead of guessing
- Fills as many complete cars as the claims allow
- Rewards people who take unpopular positions, then follows signup order
- Move, swap, lock and undo seats, or type a name into an empty one
- Exports a color-coded image, in two columns for long lists
- Arranges entirely in the browser with no account, and works offline after the first visit
- Counts visits and arrangements anonymously; names and lists never leave the device

## How it works

1. **Parse** the text into people and claims.
2. **Find the largest number of full cars** the claims can support.
3. **Allocate seats** with augmenting paths. When a wanted seat is taken, its holder moves to another position they claimed if that lets both people in.
4. **Group each person's seats** into the same car where possible, without changing who got what.
5. **Validate** the result with a separate checker that recomputes the rules from the final arrangement.

See the [allocation rules](docs/business-rules.md) and [algorithm notes](docs/algorithm.md) (both in Chinese).

## Tests

Unit tests cover parsing, allocation and validation, and compare small cases with exhaustive search. Playwright tests run the full flow on desktop Chromium and an emulated iPhone in WebKit. GitHub Actions runs everything on each push.

## Run locally

Requires Node.js 24, or 22.12 and later in the 22 line.

```sh
npm ci
npm run dev
```

| Command | Purpose |
| --- | --- |
| `npm test` | Unit tests |
| `npm run test:e2e` | Browser tests, after `npm run build` and `npx playwright install chromium webkit` |
| `npm run arrange -- examples/sample.txt` | Arrange a list from the command line |

Built with Vue 3, TypeScript and Vite. See also [deployment](docs/deployment.md) and [privacy](docs/privacy.md).

## Author

Peisi Li · [MIT License](LICENSE)
