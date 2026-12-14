import { buildForDelivery } from '../../check.mjs'
export function createVersions({ db, get, run, check, active }) {
  // 手动保存和模板脱敏后只重建，不自动改写用户源码。未复验原路径时沿用待确认标记。
  async function rebuildSource({ header, files, interactionPending }) {
    const artifact = await buildForDelivery(files, null, undefined, { autoRepair: false })
    const pending = interactionPending || artifact.interactionWarning
    delete artifact.interactionWarning
    return { header, files, artifact, ...(pending ? { interactionPending: true } : {}) }
  }
  function snapshot(pid, kind) {
    const num = get('SELECT coalesce(max(num),0)+1 AS n FROM versions WHERE pid=?', pid).n
    run('INSERT INTO versions SELECT id,?,updated,?,source FROM projects WHERE id=?', num, kind, pid)
    return num
  }
  // 项目指针与历史快照必须在同一事务提交。旧版本提交失败时两者一起回滚。
  function commitSource(p, next, kind) {
    db.exec('BEGIN IMMEDIATE')
    try {
      check(
        !active.has(p.id) &&
          run(
            'UPDATE projects SET source=?,draft=NULL,rev=rev+1,updated=? WHERE id=? AND rev=?',
            next,
            Date.now(),
            p.id,
            p.rev,
          ).changes,
        '版本冲突',
      )
      const num = snapshot(p.id, kind)
      db.exec('COMMIT')
      return { rev: p.rev + 1, num }
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }
  }
  return { snapshot, commitSource, rebuildSource }
}
// 没有完整工程的任务也显示短标题。回退标题只供列表展示，原始需求保留在任务记录中。
export function shortTitle(row) {
  const compact = (value) =>
    String(value || '')
      .replace(/[\r\n\t]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  let title = compact(row.title || row.planned)
  if (!title || title === '未完成项目') {
    const idea = compact(row.idea)
    const intent = idea.split(/[，。；！、,;!\n]/)[0]
    const match = intent.match(/^(?:给|为|面向)(.{2,18}?)(?:做|开发|设计|搭建|创建|制作|生成|实现)(.+)$/)
    const audience = match ? match[1].replace(/(?:团长|用户|顾客|商家|管理员)$/, '') : ''
    const subject = (match?.[2] || intent).replace(
      /^(?:(?:请|帮我|给我|我要|我想要|我想|做|写|开发|设计|搭建|创建|制作|生成|实现|一个|一款|一套|手机端|手机|移动端|H5|Web)\s*)+/i,
      '',
    )
    title = (subject.startsWith(audience) ? '' : audience) + subject || '项目 ' + row.id.slice(0, 6)
  }
  return [...title].length > 20 ? [...title].slice(0, 19).join('') + '…' : title
}
