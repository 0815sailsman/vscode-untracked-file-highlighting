# Untracked File Highlighter

Every line of a saved, untracked Git file gets a translucent green background in the regular editable VS Code editor, including empty lines. The extension adds a background decoration; it does not change document text, token colors, diagnostics, or editor commands.

## Install

In VS Code 1.100 or later, run **Extensions: Install from VSIX…** and choose `untracked-file-highlighter-1.0.0.vsix`. Alternatively:

```sh
code --install-extension ./untracked-file-highlighter-1.0.0.vsix
```

Open a Git workspace with the built-in Git extension enabled. Save a new file inside an open repository. The background appears once Git reports it as untracked. Stage the file and the background disappears; unstage the addition and it returns.

## Configuration

Search Settings for **Untracked File Highlighter**. Both settings apply to the window and take effect immediately.

| Setting | Default | Effect |
| --- | --- | --- |
| `untrackedFileHighlighter.enabled` | `true` | Turn highlighting on or off. |
| `untrackedFileHighlighter.backgroundColor` | `#2ea04326` | Background color; the last two hex digits control opacity. |

## How it works

After startup, `extension.js` obtains API v1 from `vscode.git`. The [Git API declarations](https://github.com/microsoft/vscode/blob/1.100.0/extensions/git/src/api/git.d.ts) define `Status.UNTRACKED` as `7`. Both the working-tree and separate untracked groups can contain that status. The extension checks exact file paths from those groups, folding case on Windows, and asks Git's `getRepository(uri)` to resolve repository ownership. It never treats a directory prefix alone as evidence that a file is untracked.

Repository state events invalidate the affected repository's cached paths. Open/close, editor visibility, document and settings events refresh the relevant editors. Each highlighted editor receives one whole-line range from the first line through the end of the last, regardless of document size. Split editors receive their own decorations. Listeners and decoration types are disposed when no longer needed.

Only `file:` documents with a matching Git status qualify. Untitled buffers, virtual documents, unopened repositories, files omitted by Git status limits, and untracked files hidden by `git.untrackedChanges` are not highlighted. Status changes follow Git's refresh timing. Paths accessed via alternate symlinks or different capitalization on non-Windows systems may not match the URI Git reports.

## Security and development

The runtime is plain JavaScript with no third-party dependencies. It uses public VS Code APIs and the built-in Git extension's read-only status and events. It makes no network requests, collects no telemetry, performs no direct filesystem access, and executes no subprocesses or Git commands. It writes no configuration, repository data, or editor content. There are no webviews or proposed APIs.

Run `npm test` for event-driven tests with simulated editor and Git APIs. Run `npm run package` to create the local VSIX using pinned `@vscode/vsce@3.6.2` (requires Node.js 20+ and npm; npm may download build tools). The package allowlist includes only the manifest, extension source, README and license in addition to generated VSIX metadata.
