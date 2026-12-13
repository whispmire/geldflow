// Change history with undo / redo.
import type { Db } from '../../shared/types';
import { Icon } from '../components/Icon';
import { Empty, PageHead } from '../components/ui';
import { cap, op } from '../state';

const ICON: Record<string, string> = { import: 'upload', 'txn.update': 'edit', 'txn.create': 'plus', 'txn.delete': 'trash', 'rules.apply': 'refresh', 'rule.put': 'wand', 'sub.detect': 'repeat', review: 'check', migration: 'history' };

export function History({ db }: { db: Db }) {
  const list = [...db.history].reverse();
  const canUndo = db.history.some((h) => !h.undone && h.patches.length);
  const canRedo = db.history.some((h) => h.undone);
  let day = '';
  return (
    <div className="page">
      <PageHead title="История изменений" sub="Каждое действие записывается. Отмена — Ctrl+Z, повтор — Ctrl+Y.">
        <button className="btn" disabled={!canUndo} onClick={() => op('undo')}><Icon name="undo" />Отменить</button>
        <button className="btn" disabled={!canRedo} onClick={() => op('redo')}><Icon name="redo" />Повторить</button>
      </PageHead>
      <div className="card">
        {list.length === 0 && <Empty icon="history" title="Изменений пока не было" />}
        {list.slice(0, 400).map((h) => {
          const d = new Date(h.at);
          const ds = d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
          const head = ds !== day ? <div className="small muted" style={{ fontWeight: 700, padding: '12px 4px 4px', textTransform: 'uppercase', letterSpacing: 0.4 }}>{ds}</div> : null;
          day = ds;
          return (
            <div key={h.id}>
              {head}
              <div className="li" style={{ opacity: h.undone ? 0.45 : 1 }}>
                <span className="cat-ico" style={{ background: 'var(--brand-soft)', color: 'var(--brand)' }}><Icon name={ICON[h.action] || ICON[h.action.split('.')[0]] || 'edit'} /></span>
                <div className="grow"><div className="t" style={{ textDecoration: h.undone ? 'line-through' : undefined }}>{cap(h.summary)}</div><div className="s">{d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })} · изменено записей: {h.patches.length}</div></div>
                {h.undone && <span className="chip">отменено</span>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
