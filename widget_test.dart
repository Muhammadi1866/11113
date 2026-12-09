import React, { useEffect, useState } from 'react'
import { sb, skeleton, SOURCES } from '../supabase.js'

const PAGE = 25
const clean = (q) => q.replace(/[,()%*]/g, ' ').trim()

// «Текшириш талаб этилади»: адабиёт ↔ объект мослигини мутахассис тасдиқлайди
export default function Review() {
  const [tab, setTab] = useState('suggested')
  return (
    <div>
      <div className="page-head"><h1>Текшириш талаб этилади</h1></div>
      <p className="muted">
        Excel'даги манзилгоҳ номлари объект номлари билан автоматик солиштирилган. Ёзилиши аниқ мос келган ва
        ягона объектга тегишли ҳоллар тасдиқланган; транслитерация (Қоратепа / Каратепа / Kara-tepa), қисман ёки
        ўхшашлик бўйича топилганлари шу ерда кутиб турибди.
      </p>
      <div className="tabs">
        <button className={tab === 'suggested' ? 'active' : ''} onClick={() => setTab('suggested')}>Таклиф этилган мосликлар</button>
        <button className={tab === 'unmatched' ? 'active' : ''} onClick={() => setTab('unmatched')}>Мос топилмаганлар</button>
      </div>
      {tab === 'suggested' ? <Suggested /> : <Unmatched />}
    </div>
  )
}

function Suggested() {
  const [site, setSite] = useState('')
  const [source, setSource] = useState('')
  const [page, setPage] = useState(0)
  const [groups, setGroups] = useState([])
  const [total, setTotal] = useState(0)

  async function load() {
    // аввал саҳифадаги нашрлар (гуруҳланган view), кейин уларнинг барча номзодлари
    let q = sb.from('review_publications').select('publication_id', { count: 'exact' })
    if (site) q = q.ilike('site_names', `%${clean(site)}%`)
    if (source) q = q.eq('source', source)
    const { data: ids, count, error } = await q.order('publication_id').range(page * PAGE, page * PAGE + PAGE - 1)
    if (error) return alert(error.message)
    setTotal(count || 0)
    const pageIds = (ids || []).map((r) => r.publication_id)
    if (!pageIds.length) return setGroups([])
    const { data } = await sb.from('review_queue').select('*').in('publication_id', pageIds).order('score', { ascending: false })
    const by = {}
    for (const r of data || []) (by[r.publication_id] ||= { pub: r, cands: [] }).cands.push(r)
    setGroups(pageIds.map((id) => by[id]).filter(Boolean))
  }
  useEffect(() => { load() }, [site, source, page]) // eslint-disable-line

  async function setStatus(linkId, status) {
    const { data: u } = await sb.auth.getUser()
    const { error } = await sb.from('publication_links')
      .update({ status, reviewed_by: u.user.id, reviewed_at: new Date().toISOString() }).eq('id', linkId)
    if (error) alert(error.message)
    load()
  }
  async function confirmOnly(group, linkId) {
    const { data: u } = await sb.auth.getUser()
    const now = new Date().toISOString()
    for (const c of group.cands) {
      await sb.from('publication_links').update({
        status: c.link_id === linkId ? 'confirmed' : 'rejected', reviewed_by: u.user.id, reviewed_at: now,
      }).eq('id', c.link_id)
    }
    load()
  }
  async function mapSite(c) {
    if (!confirm(`«${c.site_name}» номли манзилгоҳ кўрсатилган БАРЧА нашрлар «${c.object_name}» (${c.object_id}) объектига бириктирилсинми? Бошқа номзодлар рад этилади.`)) return
    const { data, error } = await sb.rpc('confirm_site_mapping', { p_site: c.site_name, p_object: c.object_id })
    if (error) return alert(error.message)
    alert(`${data} та боғланиш тасдиқланди`)
    load()
  }

  return (
    <>
      <div className="toolbar">
        <input placeholder="Манзилгоҳ номи бўйича (масалан: Каратепа)" value={site} onChange={(e) => { setPage(0); setSite(e.target.value) }} />
        <select value={source} onChange={(e) => { setPage(0); setSource(e.target.value) }}>
          <option value="">Манба: барчаси</option>
          {Object.entries(SOURCES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>
      <div className="muted small">Кутилаётган нашрлар: {total}</div>
      {groups.map((g) => (
        <div className="card" key={g.pub.publication_id}>
          <div className="pub-head">
            <span className="badge">{SOURCES[g.pub.source] || g.pub.source}</span>
            <b>{g.pub.author}</b> {g.pub.title} {g.pub.year && `(${g.pub.year})`}
            <div className="muted small">Excel'даги манзилгоҳ: «{g.pub.pub_site_name}»</div>
          </div>
          {g.cands.map((c) => (
            <div className="cand" key={c.link_id}>
              <div>
                <b>{c.object_name}</b> <span className="muted">({c.object_id}, {c.district_name || '—'})</span>
                <div className="muted small">«{c.site_name}» → усул: {c.method}, ўхшашлик: {c.score}</div>
              </div>
              <div className="actions">
                <button onClick={() => confirmOnly(g, c.link_id)} title="Фақат шу объект, қолганлари рад этилади">Фақат шу</button>
                <button className="secondary" onClick={() => setStatus(c.link_id, 'confirmed')}>Тасдиқлаш</button>
                <button className="secondary" onClick={() => setStatus(c.link_id, 'rejected')}>Рад этиш</button>
                <button className="link" onClick={() => mapSite(c)}>Шу ном учун барчасини</button>
              </div>
            </div>
          ))}
        </div>
      ))}
      <div className="pager">
        <button disabled={page === 0} onClick={() => setPage(page - 1)}>← Олдинги</button>
        <span>{page + 1} / {Math.max(1, Math.ceil(total / PAGE))}</span>
        <button disabled={(page + 1) * PAGE >= total} onClick={() => setPage(page + 1)}>Кейинги →</button>
      </div>
    </>
  )
}

function Unmatched() {
  const [rows, setRows] = useState([])
  const [active, setActive] = useState(null)
  const [q, setQ] = useState('')
  const [objs, setObjs] = useState([])

  async function load() {
    const { data } = await sb.from('publications').select('id,source,author,title,year,site_name,match_state')
      .in('match_state', ['unmatched', 'no_site']).eq('deleted', false).order('site_name').limit(500)
    // кейин қўлда бириктирилганларини чиқариб ташлаймиз
    const ids = (data || []).map((r) => r.id)
    const { data: linked } = ids.length
      ? await sb.from('publication_links').select('publication_id').in('publication_id', ids).neq('status', 'rejected')
      : { data: [] }
    const has = new Set((linked || []).map((l) => l.publication_id))
    setRows((data || []).filter((r) => !has.has(r.id)))
  }
  useEffect(() => { load() }, [])

  async function searchObj(text) {
    const s = clean(text)
    if (!s) return setObjs([])
    const sk = skeleton(s)
    const ors = [`name.ilike.%${s}%`]
    if (sk.length >= 3) ors.push(`search_text.ilike.%${sk}%`)
    const { data } = await sb.from('objects').select('id,name,district_id,period').or(ors.join(',')).eq('deleted', false).limit(15)
    setObjs(data || [])
  }
  async function link(pub, obj) {
    const { error } = await sb.from('publication_links').upsert(
      { publication_id: pub.id, object_id: obj.id, site_name: pub.site_name, status: 'confirmed', method: 'admin', score: 1, deleted: false },
      { onConflict: 'publication_id,object_id' })
    if (error) return alert(error.message)
    await sb.from('publications').update({ match_state: 'linked' }).eq('id', pub.id)
    setActive(null); setObjs([]); setQ(''); load()
  }

  return (
    <>
      <div className="muted small">Объект билан мослик топилмаган ёки манзилгоҳи кўрсатилмаган нашрлар: {rows.length}</div>
      {rows.map((p) => (
        <div className="card" key={p.id}>
          <div className="pub-head">
            <span className="badge">{SOURCES[p.source] || p.source}</span>
            <b>{p.author}</b> {p.title} {p.year && `(${p.year})`}
            <div className="muted small">Манзилгоҳ: «{p.site_name || 'кўрсатилмаган'}»</div>
          </div>
          {active === p.id ? (
            <div>
              <div className="toolbar">
                <input autoFocus placeholder="Объект номини ёзинг…" value={q} onChange={(e) => { setQ(e.target.value); searchObj(e.target.value) }} />
                <button className="secondary" onClick={() => setActive(null)}>Ёпиш</button>
              </div>
              {objs.map((o) => (
                <div className="cand" key={o.id}>
                  <div><b>{o.name}</b> <span className="muted">({o.id}) {o.period}</span></div>
                  <button onClick={() => link(p, o)}>Бириктириш</button>
                </div>
              ))}
            </div>
          ) : (
            <button className="secondary" onClick={() => { setActive(p.id); setQ(p.site_name || ''); searchObj(p.site_name || '') }}>Объектга бириктириш</button>
          )}
        </div>
      ))}
    </>
  )
}
