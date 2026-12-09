'use strict';

const section = 'untrackedFileHighlighter';
// Status is a const enum, not a runtime export of vscode.git API v1.
const UNTRACKED = 7;

/** @param {import('vscode').Uri} uri */
function fileKey(uri) {
  const path = uri.fsPath;
  return process.platform === 'win32' ? path.toLowerCase() : path;
}

/** @param {import('vscode').ExtensionContext} context */
async function activate(context) {
  const vscode = require('vscode');
  const git = vscode.extensions.getExtension('vscode.git');
  if (!git) return;

  let extension;
  try {
    extension = await git.activate();
  } catch {
    return;
  }
  if (!extension) return;

  let session;
  function configure() {
    session?.dispose();
    session = undefined;
    const config = vscode.workspace.getConfiguration(section);
    if (config.get('enabled') && extension.enabled) {
      session = highlight(vscode, extension.getAPI(1), config.get('backgroundColor'));
    }
  }
  context.subscriptions.push(
    extension.onDidChangeEnablement(configure),
    vscode.workspace.onDidChangeConfiguration(event => {
      if (event.affectsConfiguration(section)) configure();
    }),
    { dispose: () => session?.dispose() }
  );
  configure();
}

/** Manage decorations for one enabled configuration and Git API instance. */
function highlight(vscode, api, backgroundColor) {
  const { window, workspace } = vscode;
  const decoration = window.createTextEditorDecorationType({ backgroundColor, isWholeLine: true });
  const repositories = new Map();
  const decoratedVersions = new WeakMap();

  function update(editor) {
    const doc = editor.document;
    const repo = doc.uri.scheme === 'file' && api.getRepository(doc.uri);
    const entry = repo && repositories.get(repo.rootUri.toString());
    if (entry && !entry.paths) {
      entry.paths = new Set();
      const state = repo.state;
      for (const changes of [state.workingTreeChanges, state.untrackedChanges]) {
        for (const change of changes) {
          if (change.status === UNTRACKED) entry.paths.add(fileKey(change.uri));
        }
      }
    }

    if (entry && entry.paths.has(fileKey(doc.uri))) {
      if (decoratedVersions.get(editor) === doc.version) return;
      const end = doc.lineAt(doc.lineCount - 1).range.end;
      editor.setDecorations(decoration, [new vscode.Range(0, 0, end.line, end.character)]);
      decoratedVersions.set(editor, doc.version);
    } else if (decoratedVersions.delete(editor)) {
      editor.setDecorations(decoration, []);
    }
  }

  function refresh() {
    window.visibleTextEditors.forEach(update);
  }
  function refreshDocument(doc) {
    for (const editor of window.visibleTextEditors) {
      if (editor.document === doc) update(editor);
    }
  }
  function watch(repo) {
    const key = repo.rootUri.toString();
    if (repositories.has(key)) return;
    const entry = { paths: undefined, listener: repo.state.onDidChange(() => {
      entry.paths = undefined;
      refresh();
    }) };
    repositories.set(key, entry);
  }
  api.repositories.forEach(watch);
  const listeners = [
    api.onDidOpenRepository(repo => { watch(repo); refresh(); }),
    api.onDidCloseRepository(repo => {
      const key = repo.rootUri.toString();
      repositories.get(key)?.listener.dispose();
      repositories.delete(key);
      refresh();
    }),
    window.onDidChangeVisibleTextEditors(refresh),
    workspace.onDidOpenTextDocument(refreshDocument),
    workspace.onDidChangeTextDocument(event => {
      if (event.contentChanges.length) refreshDocument(event.document);
    })
  ];
  refresh();
  return {
    dispose() {
      for (const listener of listeners) listener.dispose();
      for (const entry of repositories.values()) entry.listener.dispose();
      decoration.dispose();
    }
  };
}

module.exports = { activate };
