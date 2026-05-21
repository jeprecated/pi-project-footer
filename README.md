# pi-project-footer

A [Pi](https://pi.dev/) extension that replaces Pi's footer with a richer project-focused footer.

![pi-project-footer screenshot](assets/screenshot.svg)

It shows:

- a hash-colored project chip based on the current working directory
- compact project path, branch, and session name
- token usage and estimated cost when available
- context-window usage
- current model and thinking level
- extension status segments from other Pi extensions, with empty/no-op statuses hidden by default

## Install

From git:

```sh
pi install git:github.com:jeprecated/pi-project-footer
```

For local development:

```sh
pi -e /home/jmo/Development/projects/pi-project-footer
```

Or add it to Pi settings:

```json
{
  "packages": [
    "/home/jmo/Development/projects/pi-project-footer"
  ]
}
```

## Usage

The footer installs automatically on Pi startup when the extension is enabled.

It also registers a command:

```text
/project-footer [on|off|status]
```

Examples:

```text
/project-footer status
/project-footer off
/project-footer on
```

## Configuration

Disable by default with an environment variable:

```sh
PI_PROJECT_FOOTER_DISABLED=1 pi
```

You can then enable it in the session with:

```text
/project-footer on
```

Status visibility can be tuned with environment variables:

| Variable | Default | Description |
| --- | --- | --- |
| `PI_PROJECT_FOOTER_STATUS_MODE` | `compact` | `compact` hides no-op status noise such as `goal: none`; `verbose` keeps statuses unless explicitly hidden. |
| `PI_PROJECT_FOOTER_HIDE_EMPTY_STATUSES` | `1` in compact mode, `0` in verbose mode | Hide no-op values such as `empty`, `none`, `inactive`, `disabled`, and `off`. |
| `PI_PROJECT_FOOTER_HIDE_STATUS_KEYS` | empty | Comma-separated status keys to hide, e.g. `goal,prompt-queue`. |
| `PI_PROJECT_FOOTER_MAX_STATUS_COUNT` | unlimited | Maximum number of status segments to render after sorting/filtering. |

Examples:

```sh
PI_PROJECT_FOOTER_STATUS_MODE=verbose pi
PI_PROJECT_FOOTER_HIDE_STATUS_KEYS=goal,prompt-queue pi
PI_PROJECT_FOOTER_MAX_STATUS_COUNT=3 pi
```

## Status segments

The footer renders status values published by other Pi extensions via `ctx.ui.setStatus(...)`.
In compact mode, no-op values are filtered out; for example, `goal: none` is not shown until there is an actual goal state to display.
Known status keys get shorter labels and stable ordering, including:

- `jj`
- `local-shell`
- `prompt-queue`
- `rtk`

Unknown status keys are still shown after known statuses.

A typical footer looks like this:

```text
pi-project-footer  ~/Development/projects/pi-project-footer (main) • footer-polish
↑12k ↓2.1k R38k $0.014 41.3%/200k (auto)              claude-sonnet-4 • medium
jj: clean │ goal: active │ rtk: enabled
```

## Development

```sh
npm install
npm run typecheck
npm test
pi -e ./
```

## Package manifest

This repository is a Pi package. `package.json` declares:

```json
{
  "pi": {
    "extensions": ["./extensions"]
  }
}
```

## License

MIT
