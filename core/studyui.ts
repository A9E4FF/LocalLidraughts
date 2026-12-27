import { Game, Path } from './tree';
import { Study, studyToJson, studyFromJson, studyToPdn, Chapter } from './study';
import { VARIANTS, VariantKey } from './rules';

declare const window: any;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export interface Host {
  getGame(): Game;
  getPath(): Path;
  getFlipped(): boolean;
  /** Show another chapter's game on the board. */
  show(game: Game, path: Path, flipped: boolean): void;
  selectedVariant(): VariantKey;
}

export interface StudyApi {
  /** The analysis board loaded a different game into the current chapter (Open PDN). */
  gameReplaced(g: Game): void;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

export function mountStudy(host: Host): StudyApi {
  let study = new Study();
  study.add(host.getGame());
  let studyFile: string | null = null;
  let message = '';

  const tabMoves = $('tabmoves'), tabStudy = $('tabstudy'), moves = $('moves'), pane = $('chapters');
  const showTab = (study_: boolean) => {
    moves.style.display = study_ ? 'none' : '';
    pane.style.display = study_ ? '' : 'none';
    tabMoves.classList.toggle('on', !study_); tabStudy.classList.toggle('on', study_);
  };
  tabMoves.addEventListener('click', () => showTab(false));
  tabStudy.addEventListener('click', () => { showTab(true); render(); });

  /** Remember where the user was in the current chapter. */
  const stash = () => {
    const ch = study.chapter;
    ch.game = host.getGame();
    ch.path = host.getPath().slice();
    ch.orientation = host.getFlipped() ? 'black' : 'white';
  };

  const select = (i: number) => {
    stash();
    study.current = i;
    const ch = study.chapter;
    host.show(ch.game, ch.path, ch.orientation === 'black');
    render();
  };

  const say = (t: string) => { message = t; const m = document.getElementById('studymsg'); if (m) m.textContent = t; };

  const button = (label: string, fn: () => void, cls?: string) => { const b = el('button', cls, label); b.addEventListener('click', fn); return b; };
  const row = (...kids: HTMLElement[]) => { const r = el('div', 'row'); kids.forEach(k => r.appendChild(k)); return r; };

  const addAndShow = (chs: Chapter[]) => { if (chs.length) select(study.chapters.indexOf(chs[0])); };

  const importPdn = async () => {
    const res = await window.api.openPdn();
    if (!res) return;
    stash();
    const before = study.chapters.length;
    const problems: string[] = [];
    const chs = study.addFromPdn(res.text, problems);
    say(`Added ${study.chapters.length - before} chapter(s) from ${res.path}` + (problems.length ? `. ${problems[0]}` + (problems.length > 1 ? ` (and ${problems.length - 1} more)` : '') : ''));
    addAndShow(chs);
  };

  const pasteDialog = () => {
    const modal = $('modal'), box = $('modalbox');
    box.textContent = '';
    box.appendChild(el('h3', undefined, 'Add chapters from text'));
    box.appendChild(el('div', 'hint', 'Paste one or more games in PDN format, or a position as FEN (for example W:W31,32:B1,2).'));
    const ta = el('textarea'); ta.style.height = '220px'; box.appendChild(ta);
    const ok = button('Add', () => {
      const t = ta.value.trim();
      if (!t) return;
      stash();
      let chs: Chapter[];
      if (/^[WB]:/.test(t) && t.indexOf('[') < 0) {
        const g = new Game(VARIANTS[host.selectedVariant()], t);
        chs = [study.add(g, 'Position ' + (study.chapters.length + 1))];
      } else { const problems: string[] = []; chs = study.addFromPdn(t, problems); if (problems.length) say(problems[0]); }
      modal.style.display = 'none';
      addAndShow(chs);
    }, 'on');
    box.appendChild(row(button('Cancel', () => { modal.style.display = 'none'; }), el('span', 'spacer'), ok));
    modal.style.display = '';
    ta.focus();
  };

  const saveStudy = async (asNew: boolean) => {
    stash();
    const name = study.name.replace(/[^\w\- ]+/g, '_') + '.lstudy';
    const f = await window.api.saveStudy(name, studyToJson(study), asNew ? null : studyFile);
    if (f) { studyFile = f; say('Saved ' + f); } 
  };

  const openStudy = async () => {
    const res = await window.api.openStudy();
    if (!res) return;
    try { study = studyFromJson(res.text); studyFile = res.path; say('Opened ' + res.path); select0(); }
    catch (e: any) { say('Could not open the study: ' + e.message); render(); }
  };
  /** After replacing the whole study, show its current chapter without stashing the old one. */
  const select0 = () => { const ch = study.chapter; host.show(ch.game, ch.path, ch.orientation === 'black'); render(); };

  const exportPdn = async () => {
    stash();
    const f = await window.api.savePdn(study.name.replace(/[^\w\- ]+/g, '_') + '.pdn', studyToPdn(study));
    if (f) say('Exported ' + f);
  };

  function render() {
    pane.textContent = '';
    // study header
    const name = el('input'); name.type = 'text'; name.value = study.name; name.className = 'studyname'; name.placeholder = 'Study name';
    name.addEventListener('input', () => { study.name = name.value; });
    pane.appendChild(name);
    const desc = el('textarea'); desc.placeholder = 'Study description'; desc.value = study.description; desc.style.height = '44px';
    desc.addEventListener('input', () => { study.description = desc.value; });
    pane.appendChild(desc);

    // chapter list
    const list = el('div', 'chlist');
    study.chapters.forEach((ch, i) => {
      const r = el('div', 'chrow' + (i === study.current ? ' cur' : ''));
      r.appendChild(el('span', 'chnum', '' + (i + 1)));
      if (i === study.current) {
        const n = el('input'); n.type = 'text'; n.value = ch.name; n.addEventListener('input', () => { ch.name = n.value; }); r.appendChild(n);
      } else {
        const n = el('span', 'chname', ch.name); n.addEventListener('click', () => select(i)); r.appendChild(n);
      }
      r.appendChild(el('span', 'chvar', VARIANTS[ch.game.variant.key].name.replace(/ \(.*/, '')));
      if (i === study.current) {
        r.appendChild(button('▲', () => { study.move(i, -1); render(); }));
        r.appendChild(button('▼', () => { study.move(i, 1); render(); }));
      }
      list.appendChild(r);
    });
    pane.appendChild(list);

    pane.appendChild(row(
      button('Add chapter', () => { stash(); const ch = study.addBlank(host.selectedVariant()); select(study.chapters.indexOf(ch)); }),
      button('Import PDN…', importPdn),
      button('Paste PDN / FEN…', pasteDialog),
    ));
    pane.appendChild(row(
      button('Duplicate', () => { stash(); addAndShow([study.duplicate(study.current)]); }),
      button('Delete chapter', () => {
        const i = study.current;
        if (study.chapters.length === 1) { study.chapters = []; study.addBlank(host.selectedVariant()); study.current = 0; }
        else study.remove(i);
        select0();
      }),
    ));
    const cd = el('textarea'); cd.placeholder = 'Chapter description'; cd.value = study.chapter.description; cd.style.height = '60px';
    cd.addEventListener('input', () => { study.chapter.description = cd.value; });
    pane.appendChild(cd);
    pane.appendChild(row(
      button('Open study…', openStudy),
      button('Save study', () => saveStudy(false), 'on'),
      button('Save as…', () => saveStudy(true)),
      button('Export all as PDN…', exportPdn),
    ));
    const msg = el('div', 'hint', message); msg.id = 'studymsg'; pane.appendChild(msg);
  }

  showTab(false);
  render();
  return {
    gameReplaced(g: Game) { study.chapter.game = g; study.chapter.path = []; if (pane.style.display !== 'none') render(); },
  };
}
