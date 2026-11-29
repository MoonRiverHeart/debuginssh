import type { CommandTemplate } from './types'

/**
 * Starter command templates. They are ordinary shell commands the user can
 * edit or remove; nothing here talks to a simulated backend.
 */
export const COMMAND_TEMPLATES: CommandTemplate[] = [
  {
    id: 'cmd-1',
    name: '发布最新构建',
    command: 'git pull --ff-only && npm ci && npm run build && pm2 reload api',
    description: '拉取、构建并平滑重载',
    folder: '部署发布',
    favorite: true,
    uses: 0,
  },
  {
    id: 'cmd-2',
    name: '查看 Nginx 错误日志',
    command: 'tail -n 200 -f /var/log/nginx/error.log',
    description: '实时跟随错误日志',
    folder: '日志排查',
    favorite: true,
    uses: 0,
  },
  {
    id: 'cmd-3',
    name: '服务状态',
    command: 'systemctl status api --no-pager -l',
    description: '单元状态与最近日志',
    folder: '日志排查',
    uses: 0,
  },
  {
    id: 'cmd-4',
    name: '数据库大小',
    command: "psql -U postgres -c \"select pg_size_pretty(pg_database_size('app'));\"",
    description: '数据库占用空间',
    folder: '数据库',
    uses: 0,
  },
  {
    id: 'cmd-5',
    name: '磁盘与内存',
    command: 'df -h && free -m && uptime',
    description: '巡检磁盘、内存、负载',
    folder: '系统巡检',
    favorite: true,
    uses: 0,
  },
  {
    id: 'cmd-6',
    name: '容器状态',
    command: 'docker compose ps --format "table {{.Name}}\\t{{.Status}}"',
    description: '列出 compose 容器',
    folder: '系统巡检',
    uses: 0,
  },
  {
    id: 'cmd-7',
    name: '清理旧发布包',
    command: 'find /var/www/app/releases -maxdepth 1 -type d -mtime +14 -exec rm -rf {} +',
    description: '清理 14 天前发布',
    folder: '部署发布',
    uses: 0,
  },
  {
    id: 'cmd-8',
    name: '慢查询 Top 10',
    command:
      "psql -U postgres -c \"select query, calls, mean_exec_time from pg_stat_statements order by mean_exec_time desc limit 10;\"",
    description: '按平均耗时排序',
    folder: '数据库',
    uses: 0,
  },
]

export const COMMAND_FOLDERS = [
  { id: 'all', name: '全部命令', count: COMMAND_TEMPLATES.length },
  { id: 'deploy', name: '部署发布', count: 2 },
  { id: 'logs', name: '日志排查', count: 2 },
  { id: 'db', name: '数据库', count: 2 },
  { id: 'ops', name: '系统巡检', count: 2 },
]

export const LOG_LEVEL_COLORS: Record<string, string> = {
  INFO: '#38bdf8',
  WARN: '#ffcc00',
  ERROR: '#ff5f57',
  DEBUG: '#b06dff',
  TRACE: '#808080',
}
