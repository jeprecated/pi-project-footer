# pi-project-footer

A [Pi](https://pi.dev/) extension that replaces Pi's footer with a richer project-focused footer.

It shows:

- a hash-colored project chip based on the current working directory
- compact project path, branch, and session name
- token usage and estimated cost when available
- context-window usage
- current model and thinking level
- extension status segments from other Pi extensions

## Install

From git:

```sh
pi install git:github.com:ohare93/pi-project-footer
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

## Status segments

The footer renders status values published by other Pi extensions via `ctx.ui.setStatus(...)`.
Known status keys get shorter labels and stable ordering, including:

- `jj`
- `local-shell`
- `prompt-queue`
- `rtk`

Unknown status keys are still shown after known statuses.

## Development

```sh
npm install
npm run typecheck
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
