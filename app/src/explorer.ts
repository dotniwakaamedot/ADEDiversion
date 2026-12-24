type TreeRow = { id: string; relative: string; type: string };
type TreePage = { rows: TreeRow[]; next?: string };
type Branch = { element: HTMLElement; id: string; relative: string; next?: string; request: number; loading?: Promise<void>;
  children: Map<string, { row: TreeRow; node: HTMLElement; branch?: Branch }> };

const explorer = (() => {
  const get = (id: string) => document.getElementById(id)!;
  const info = get('tree-info');
  const reload = get('reload-tree') as HTMLButtonElement;
  const query = get('query') as HTMLInputElement;
  const filter = get('filter') as HTMLInputElement;
  const expanded = new Map<string, Set<string>>();
  let open = new Set<string>();
  let version = -1, epoch = 0, preview = 0, search = 0, navigation = 0;
  let previewPath = '';
  let root: Branch | undefined;

  function tab(files: boolean) {
    get('changes-pane').hidden = files;
    get('files-pane').hidden = !files;
    get('files-tab').setAttribute('aria-pressed', String(files));
    get('changes-tab').setAttribute('aria-pressed', String(!files));
  }
  get('files-tab').onclick = () => tab(true);
  get('changes-tab').onclick = () => tab(false);
  tab(true);
  const filterChanges = () => {
    for (const button of fileButtons) {
      button.hidden = !button.textContent?.toLowerCase().includes(filter.value.toLowerCase());
      const jump = button.nextElementSibling as HTMLElement | null;
      if (jump?.textContent === 'ツリーで表示') jump.hidden = button.hidden;
    }
  };
  filter.oninput = filterChanges;

  async function call<T>(action: string, id = '', value = '') {
    const before = epoch;
    const response = await window.workspace.folder(version, action, id, value);
    if (before !== epoch) throw new Error('失効');
    if (response.error) throw new Error(response.error);
    return response.result as T;
  }

  function control(label: string, run: () => Promise<void>) {
    const button = document.createElement('button');
    button.textContent = label;
    button.onclick = () => {
      const before = epoch;
      void run().catch(error => { if (before === epoch) info.textContent = error.message; });
    };
    return button;
  }

  function close() {
    ++preview;
    previewPath = '';
    get('preview-body').textContent = get('preview-name').textContent = '';
    get('preview').hidden = true;
  }
  get('close-preview').onclick = () => {
    close();
    document.querySelector<HTMLTextAreaElement>('#terminal-screen textarea')?.focus();
  };

  async function showText(row: TreeRow) {
    const token = ++preview;
    previewPath = row.relative;
    get('preview').hidden = false;
    get('preview').scrollIntoView({ block: 'nearest' });
    get('preview-name').textContent = row.relative + '（読み取り専用）';
    const body = get('preview-body');
    body.textContent = '取得中…';
    body.scrollTop = 0;
    try {
      const text = await call<string>('read', row.id);
      if (token === preview) body.textContent = text || '（空のファイル）';
    } catch (error) { if (token === preview) body.textContent = (error as Error).message; }
  }

  function add(parent: Branch, row: TreeRow) {
    const name = row.relative.split('\\').pop()!;
    const node = document.createElement(row.type === 'd' ? 'details' : 'div');
    let branch: Branch | undefined;
    if (row.type === 'd') {
      const summary = document.createElement('summary');
      summary.textContent = name;
      const element = document.createElement('div');
      const sub: Branch = { element, id: row.id, relative: row.relative, request: 0, children: new Map() };
      branch = sub;
      node.append(summary, control('更新', () => load(sub)), element);
      const details = node as HTMLDetailsElement;
      details.ontoggle = () => {
        if (!node.isConnected) return;
        if (details.open) {
          open.add(row.relative);
          if (!sub.request) void load(sub);
        } else open.delete(row.relative);
      };
      details.open = open.has(row.relative);
    } else if (row.type === 'f') {
      node.append(control(name, () => showText(row)), control('差分', async () => {
        const generation = readGeneration;
        if (!displayedSnapshot || !canReadDiversion()) throw new Error('変更一覧を再取得してください。');
        const match = await call<{ snapshot: string; entry: string }>('change', row.id, displayedSnapshot);
        if (generation !== readGeneration || match.snapshot !== displayedSnapshot || !canReadDiversion()) throw new Error('変更一覧を再取得してください。');
        tab(false);
        await showFileDiff(match.snapshot, match.entry, generation);
      }));
    } else node.textContent = name + '（リンクなど・対象外）';
    if (row.type !== 'x') {
      node.append(control('コピー', async () => { await call('copy', row.id); info.textContent = '相対パスをコピーしました。'; }),
        control('場所を表示', async () => { await call('reveal', row.id); info.textContent = 'エクスプローラーに表示を依頼しました。'; }));
    }
    parent.children.set(row.relative, { row, node, branch });
    parent.element.append(node);
  }

  async function load(branch: Branch, more = false) {
    // Navigation and a click on "next" must consume the same cursor only once.
    if (more && branch.loading) return branch.loading;
    const loading = branch.loading = loadPage(branch, more);
    try { await loading; }
    finally { if (branch.loading === loading) branch.loading = undefined; }
  }

  async function loadPage(branch: Branch, more: boolean) {
    const request = ++branch.request, before = epoch;
    const target = branch.element;
    if (!more) {
      if (!branch.relative || previewPath.startsWith(branch.relative + '\\')) close();
      branch.children.clear();
      branch.next = undefined;
      target.replaceChildren();
      if (!branch.id) { stop(); info.textContent = ''; }
    }
    target.querySelector(':scope > .continue')?.remove();
    const status = document.createElement('div');
    status.className = 'continue';
    status.textContent = '取得中…';
    target.append(status);
    try {
      const page = await call<TreePage>('list', branch.id, more ? branch.next : '');
      if (request !== branch.request || before !== epoch || !target.isConnected) return;
      status.remove();
      branch.next = page.next;
      for (const row of page.rows) add(branch, row);
      if (!page.rows.length) target.textContent = '空のフォルダーです。';
      if (page.next) {
        const next = control('次の200件', () => load(branch, true));
        next.className = 'continue';
        target.append(next);
      }
    } catch (error) {
      if (before !== epoch || request !== branch.request) return;
      branch.next = undefined;
      status.textContent = (error as Error).message;
      status.append(control('再試行', () => load(branch)));
    }
  }

  async function locate(relative: string, changeId?: string, snapshot?: string) {
    const token = ++navigation;
    let branch = root;
    let path = '';
    tab(true);
    for (const part of relative.split('\\')) {
      if (!branch || token !== navigation) return;
      path = path ? path + '\\' + part : part;
      if (branch.loading) await branch.loading;
      while (!branch.children.has(path) && branch.next && token === navigation) await load(branch, true);
      const found = branch.children.get(path);
      if (!found || !found.node.isConnected || token !== navigation) throw new Error('ツリーを更新してください。');
      if (found.branch) {
        branch = found.branch;
        (found.node as HTMLDetailsElement).open = true;
        if (!branch.request) await load(branch);
      } else if (path === relative && found.row.type === 'f') {
        await call('check', found.row.id);
        if (changeId) {
          const match = await call<{entry: string; snapshot: string}>('change', found.row.id, snapshot);
          if (match.entry !== changeId || match.snapshot !== snapshot || snapshot !== displayedSnapshot) throw new Error('変更を再取得してください。');
        }
        if (token !== navigation) return;
        get('tree').querySelector('.located')?.classList.remove('located');
        found.node.classList.add('located');
        found.node.scrollIntoView({ block: 'center' });
        return;
      } else throw new Error('対応するファイルを確認できません。');
    }
    throw new Error('対象を再取得してください。');
  }

  function stop() {
    ++search;
    ++navigation;
    if (version >= 0) void call('cancel').catch(() => {});
    get('matches').replaceChildren();
    get('search-info').textContent = '';
  }
  query.oninput = stop;
  get('cancel-search').onclick = stop;
  get('search-files').onclick = async () => {
    stop();
    const token = search;
    const message = get('search-info');
    message.textContent = '検索中…';
    try {
      const data = await call<{ matches: TreeRow[]; partial: boolean; notice?: string }>('find', '', query.value);
      if (token !== search) return;
      message.textContent = data.matches.length + ' 件' + (data.partial ? '　' + (data.notice || '未検索範囲あり') : '');
      for (const match of data.matches) get('matches').append(control(match.relative, async () => {
        const relative = await call<string>('locate', match.id);
        if (token === search) await locate(relative);
      }));
    } catch (error) { if (token === search) message.textContent = (error as Error).message; }
  };
  reload.onclick = () => { if (root) void load(root); };
  return {
    filterChanges,
    reset(id: string | null, revision: number) {
      ++epoch;
      version = revision;
      close();
      stop();
      query.value = filter.value = '';
      query.disabled = reload.disabled = !id;
      (get('search-files') as HTMLButtonElement).disabled = !id;
      info.textContent = id ? '' : '未選択';
      get('tree').replaceChildren();
      root = undefined;
      if (!id) return;
      open = expanded.get(id) ?? new Set();
      expanded.set(id, open);
      root = { element: get('tree'), id: '', relative: '', request: 0, children: new Map() };
      void load(root);
    },
    async fromChange(id: string, snapshot: string) {
      const before = epoch;
      try {
        const match = await call<{relative: string}>('tree', id, snapshot);
        await locate(match.relative, id, snapshot);
      } catch (error) { if (before === epoch) { tab(true); info.textContent = (error as Error).message; } }
    }
  };
})();
