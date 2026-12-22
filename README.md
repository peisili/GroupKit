# GroupKit

[简体中文](README.zh-CN.md)

GroupKit arranges numbered claims from group-chat signup lists. The Vue 3, Vite and TypeScript app shares the Phase 2.2 parser, optimizer and validator with the CLI. It runs locally in the browser and saves drafts and recent results on the device.

```sh
npm ci
npm run dev
```

Open the Vite URL and load the anonymized example. Review the parsed entries, adjust positions or claim temperatures, then arrange. The result shows the original signup order and per-car seats. Move or swap assignments at the same position, fill empty seats from unused claims or by typing a name, lock seats, or undo changes. Typed names count as filled seats and are added to the end of the roster, numbered on from the last entry and merged by name; arranging again clears them. Valid results can be exported as a color JPG that opens in the page; long-press it to save or forward. Rosters of 26 or more rows export in two columns. When only the final car is incomplete, `4车🌧️368` means positions 3, 6 and 8 are missing.

Claims may follow the nickname directly (`j.lemon2357`, `不吃香菜、127`, `示例A12可带`). Use a space or colon when the nickname ends in digits, as in `小林2026 25`. Without a separator, the parser reads the entire trailing run of ASCII or full-width digits before flags and notes. If any digit is invalid, it leaves the line intact for review. Use brackets for multi-digit positions such as `[12,2]`. Assignments stay together when possible. The legacy `可拆` flag has no effect.

The CLI remains available with `npm run arrange -- examples/sample.txt`. See [business rules](docs/business-rules.md), [algorithm](docs/algorithm.md), [deployment](docs/deployment.md), and [privacy](docs/privacy.md). Licensed under the [MIT License](LICENSE).
