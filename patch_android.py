import React, { useEffect, useState } from 'react'
import { sb } from '../supabase.js'

export default function Dashboard({ go }) {
  const [s, setS] = useState(null)
  useEffect(() => {
    const c = (t, f = (q) => q) => f(sb.from(t).select('*', { count: 'exact', head: true })).then((r) => r.count ?? 0)
    Promise.all([
      c('objects', (q) => q.eq('deleted', false)),
      c('publications', (q) => q.eq('deleted', false)),
      c('dissertations', (q) => q.eq('deleted', false)),
      c('publication_links', (q) => q.eq('status', 'confirmed').eq('deleted', false)),
      c('publication_links', (q) => q.eq('status', 'needs_review').eq('deleted', false)),
      c('submissions', (q) => q.eq('status', 'new')),
      c('objects', (q) => q.eq('deleted', false).not('lat', 'is', null)),
    ]).then(([objects, pubs, diss, confirmed, review, subs, coords]) =>
      setS({ objects, pubs, diss, confirmed, review, subs, coords }))
  }, [])
  if (!s) return <div className="muted">Юкланмоқда…</div>
  const Card = ({ n, label, to, warn }) => (
    <button className={`stat ${warn ? 'warn' : ''}`} onClick={() => to && go(to)}>
      <div className="n">{n}</div><div>{label}</div>
    </button>
  )
  return (
    <div>
      <div className="page-head"><h1>Бош саҳифа</h1></div>
      <div className="stats">
        <Card n={s.objects} label="Археологик объект" to="objects" />
        <Card n={s.pubs} label="Нашр (адабиёт)" to="publications" />
        <Card n={s.diss} label="Диссертация" to="dissertations" />
        <Card n={s.confirmed} label="Тасдиқланган боғланиш" />
        <Card n={s.review} label="Текшириш талаб этилади" to="review" warn={s.review > 0} />
        <Card n={s.subs} label="Янги юборилган маълумот" to="submissions" warn={s.subs > 0} />
        <Card n={`${s.coords} / ${s.objects}`} label="Координатаси киритилган" to="objects" />
      </div>
      <h3>Иш тартиби</h3>
      <ol className="prose">
        <li>«Текшириш талаб этилади» бўлимида адабиёт ↔ объект мосликларини тасдиқланг ёки рад этинг.</li>
        <li>Объект саҳифасида координаталар, фото, қисқача маълумот ва илмий ўрганилиш тарихини тўлдиринг.</li>
        <li>Мобил иловадан келган маълумотларни кўриб чиқинг — юборувчига хат автоматик кетади.</li>
        <li>Барча ўзгаришлар интернет мавжуд бўлганда иловага ўзи синхронланади.</li>
      </ol>
    </div>
  )
}
