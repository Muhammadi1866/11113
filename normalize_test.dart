import React, { useEffect, useState } from 'react'
import { sb } from '../supabase.js'

const KIND = {
  new_object: 'Янги объект', correction: 'Тузатиш', publication: 'Янги адабиёт',
  coordinates: 'Координаталар', other: 'Бошқа',
}
const STATUS = { new: 'Янги', reviewing: 'Кўриб чиқилмоқда', accepted: 'Қабул қилинди', rejected: 'Рад этилди' }

export default function Submissions() {
  const [status, setStatus] = useState('new')
  const [rows, setRows] = useState([])
  const [open, setOpen] = useState(null)

  async function load() {
    let q = sb.from('submissions').select('*').order('created_at', { ascending: false }).limit(200)
    if (status) q = q.eq('status', status)
    const { data, error } = await q
    if (error) return alert(error.message)
    setRows(data || [])
  }
  useEffect(() => { load() }, [status])

  return (
    <div>
      <div className="page-head"><h1>Юборилган маълумотлар</h1></div>
      <p className="muted">Мобил иловадан юборилган янги илмий маълумотлар. Ҳолат ўзгартирилганда юборувчига электрон почта орқали хабар кетади.</p>
      <div className="tabs">
        {[['new', 'Янги'], ['reviewing', 'Кўриб чиқилмоқда'], ['accepted', 'Қабул қилинган'], ['rejected', 'Рад этилган'], ['', 'Барчаси']].map(([k, l]) => (
          <button key={k} className={status === k ? 'active' : ''} onClick={() => setStatus(k)}>{l}</button>
        ))}
      </div>
      <table>
        <thead><tr><th>Сана</th><th>Тури</th><th>Сарлавҳа</th><th>Объект</th><th>Юборувчи</th><th>Ҳолат</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} onClick={() => setOpen(r)}>
              <td>{new Date(r.created_at).toLocaleString('uz-UZ')}</td>
              <td>{KIND[r.kind] || r.kind}</td>
              <td>{r.title}</td>
              <td>{r.object_id || '—'}</td>
              <td>{r.author_name}<div className="muted small">{r.author_email}</div></td>
              <td><span className={`badge s-${r.status}`}>{STATUS[r.status]}</span></td>
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <div className="muted">Ёзувлар йўқ.</div>}
      {open && <Detail row={open} onClose={(c) => { setOpen(null); if (c) load() }} />}
    </div>
  )
}

function Detail({ row, onClose }) {
  const [reply, setReply] = useState(row.admin_reply || '')
  const [urls, setUrls] = useState([])
  useEffect(() => {
    const paths = row.attachments || []
    if (!paths.length) return
    sb.storage.from('submissions').createSignedUrls(paths, 3600).then(({ data }) => setUrls((data || []).map((d) => d.signedUrl)))
  }, [row])

  async function update(status) {
    const { error } = await sb.from('submissions').update({ status, admin_reply: reply.trim() || null }).eq('id', row.id)
    if (error) return alert(error.message)
    onClose(true)
  }

  return (
    <div className="modal" onClick={() => onClose(false)}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head"><h2>{row.title}</h2><button className="link" onClick={() => onClose(false)}>✕</button></div>
        <p><b>{KIND[row.kind]}</b> {row.object_id && <>· объект: <code>{row.object_id}</code></>}</p>
        <p><b>Юборувчи:</b> {row.author_name}, <a href={`mailto:${row.author_email}`}>{row.author_email}</a>{row.affiliation && ` — ${row.affiliation}`}</p>
        <div className="prose">{row.body}</div>
        {row.sources && <><h3>Манбалар</h3><div className="prose">{row.sources}</div></>}
        {urls.map((u) => <a key={u} href={u} target="_blank" rel="noreferrer"><img className="att" src={u} alt="" /></a>)}
        <h3>Жавоб / изоҳ (юборувчига хатда кетади)</h3>
        <textarea rows={4} value={reply} onChange={(e) => setReply(e.target.value)} />
        <div className="sheet-foot">
          <button className="secondary" onClick={() => update('reviewing')}>Кўриб чиқилмоқда</button>
          <span style={{ flex: 1 }} />
          <button className="danger" onClick={() => update('rejected')}>Рад этиш</button>
          <button onClick={() => update('accepted')}>Қабул қилиш</button>
        </div>
        <p className="muted small">Қабул қилингач, маълумотни «Объектлар» ёки «Адабиётлар» бўлимида тегишли ёзувга киритинг — у кейинги синхронлашда мобил иловада пайдо бўлади.</p>
      </div>
    </div>
  )
}
