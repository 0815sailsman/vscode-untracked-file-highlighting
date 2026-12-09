'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require.resolve('../extension'), 'utf8');

function event() {
  const listeners = new Set();
  const subscribe = handler => {
    listeners.add(handler);
    return { dispose: () => listeners.delete(handler) };
  };
  subscribe.fire = value => listeners.forEach(handler => handler(value));
  subscribe.size = () => listeners.size;
  return subscribe;
}

function uri(path, scheme = 'file') {
  return { scheme, fsPath: path, toString: () => `${scheme}:${path}` };
}
function repository(path) {
  return {
    rootUri: uri(path),
    state: { onDidChange: event(), workingTreeChanges: [], untrackedChanges: [] }
  };
}
function editor(path, scheme) {
  return {
    document: {
      uri: uri(path, scheme), version: 1, lineCount: 3,
      lineAt: line => ({ range: { end: { line, character: 0 } } })
    },
    calls: [],
    setDecorations(type, ranges) { this.calls.push({ type, ranges }); }
  };
}

test('editor and repository lifecycles, Git status transitions, settings and disposal', async () => {
  const root = repository('/project');
  const nested = repository('/project/lib');
  const other = repository('/other');
  const repositories = [root, other];
  const api = {
    repositories, onDidOpenRepository: event(), onDidCloseRepository: event(),
    getRepository(uri) {
      const owner = [...repositories].reverse().find(r => uri.fsPath.startsWith(r.rootUri.fsPath + '/'));
      return owner && { ...owner }; // The real API can return fresh wrappers.
    }
  };
  const git = { enabled: true, getAPI(v) { assert.equal(v, 1); return api; }, onDidChangeEnablement: event() };
  const first = editor('/project/lib/new #1');
  const split = editor('');
  split.document = first.document;
  const second = editor('/other/new');
  const untouched = [
    editor('/project/modified'), editor('/project/ignored'), editor('/outside/new'),
    editor('/other/new', 'untitled')
  ];
  const change = { uri: first.document.uri, status: 7 };
  root.state.workingTreeChanges = [change, ...[5, 8].map((status, i) => ({ status, uri: untouched[i].document.uri }))];
  other.state.untrackedChanges = [{ uri: second.document.uri, status: 7 }];
  const config = { enabled: true, backgroundColor: '#2ea04326', get(key) { return this[key]; } };
  const window = {
    visibleTextEditors: [first, second, ...untouched],
    onDidChangeVisibleTextEditors: event(),
    createTextEditorDecorationType: options => ({ ...options, dispose() { this.disposed = true; } })
  };
  const workspace = {
    onDidOpenTextDocument: event(), onDidChangeTextDocument: event(),
    onDidChangeConfiguration: event(), getConfiguration: () => config
  };
  const vscode = {
    window, workspace, extensions: { getExtension: () => ({ activate: async () => git }) },
    Range: class { constructor(...args) { this.coordinates = args; } }
  };
  const module = { exports: {} };
  vm.runInNewContext(source, { module, process, require(name) { assert.equal(name, 'vscode'); return vscode; } });
  const subscriptions = [];
  await module.exports.activate({ subscriptions });
  const last = e => e.calls.at(-1);
  assert.deepEqual(last(first).ranges[0].coordinates, [0, 0, 2, 0]);
  assert.equal(last(first).type.isWholeLine, true);
  assert.equal(last(second).type.backgroundColor, '#2ea04326');
  assert.ok(untouched.every(e => !e.calls.length));
  window.visibleTextEditors.push(split);
  window.onDidChangeVisibleTextEditors.fire();
  assert.equal(first.calls.length, 1);
  for (const lines of [5, 1]) {
    first.document.lineCount = lines;
    first.document.version++;
    workspace.onDidChangeTextDocument.fire({ document: first.document, contentChanges: [{}] });
    for (const e of [first, split]) assert.deepEqual(last(e).ranges[0].coordinates, [0, 0, lines - 1, 0]);
  }
  repositories.push(nested);
  api.onDidOpenRepository.fire(nested);
  assert.equal(last(first).ranges.length, 0);
  nested.state.untrackedChanges = [change];
  nested.state.onDidChange.fire();
  assert.equal(last(split).ranges.length, 1);
  nested.state.untrackedChanges = []; // Staged; index statuses are never eligible.
  nested.state.onDidChange.fire();
  assert.equal(last(split).ranges.length, 0);
  nested.state.untrackedChanges = [change]; // Unstaged new file.
  nested.state.onDidChange.fire();
  assert.equal(last(first).ranges.length, 1);
  repositories.pop();
  api.onDidCloseRepository.fire({ ...nested });
  assert.equal(nested.state.onDidChange.size(), 0);
  const settingsChanged = () => workspace.onDidChangeConfiguration.fire({ affectsConfiguration: () => true });
  const oldType = last(first).type;
  config.backgroundColor = '#ff000030';
  settingsChanged();
  assert.ok(oldType.disposed);
  assert.equal(last(split).type.backgroundColor, config.backgroundColor);
  config.enabled = false;
  settingsChanged();
  assert.ok(last(split).type.disposed);
  config.enabled = true;
  git.enabled = false;
  settingsChanged();
  assert.equal(root.state.onDidChange.size(), 0);
  git.enabled = true;
  git.onDidChangeEnablement.fire(true);
  assert.equal(last(first).ranges.length, 1);
  subscriptions.forEach(subscription => subscription.dispose());
  for (const ev of [git.onDidChangeEnablement, api.onDidCloseRepository, root.state.onDidChange,
    other.state.onDidChange, workspace.onDidChangeTextDocument, window.onDidChangeVisibleTextEditors]) {
    assert.equal(ev.size(), 0);
  }
  assert.ok(last(first).type.disposed);
});
