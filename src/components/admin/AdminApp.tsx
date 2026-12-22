import AdminShell from './AdminShell'
import ActivityList from './ActivityList'
import ActivityEditor from './ActivityEditor'
import StorageList from './StorageList'
import RepairList from './RepairList'

export type AdminView = 'activity-list' | 'news-list' | 'activity-editor' | 'news-editor' | 'storage' | 'repair'

interface Props {
  view: AdminView
  kind?: 'activity' | 'news'
  mode?: 'new' | 'edit'
}

export default function AdminApp({ view, kind = 'activity', mode = 'new' }: Props) {
  return (
    <AdminShell>
      {view === 'activity-list' && <ActivityList kind="activity" />}
      {view === 'news-list' && <ActivityList kind="news" />}
      {(view === 'activity-editor' || view === 'news-editor') && (
        <ActivityEditor kind={kind} mode={mode} />
      )}
      {view === 'storage' && <StorageList />}
      {view === 'repair' && <RepairList />}
    </AdminShell>
  )
}
