// 用于在消息中标记技能/命令元数据的XML标签名称
export const COMMAND_NAME_TAG = 'command-name'
export const COMMAND_MESSAGE_TAG = 'command-message'
export const COMMAND_ARGS_TAG = 'command-args'

// 用户消息中终端/bash命令输入和输出的XML标签名称
// 这些标签包装表示终端活动的内容，而不是实际的用户提示
export const BASH_INPUT_TAG = 'bash-input'
export const BASH_STDOUT_TAG = 'bash-stdout'
export const BASH_STDERR_TAG = 'bash-stderr'
export const LOCAL_COMMAND_STDOUT_TAG = 'local-command-stdout'
export const LOCAL_COMMAND_STDERR_TAG = 'local-command-stderr'
export const LOCAL_COMMAND_CAVEAT_TAG = 'local-command-caveat'

// 所有表示消息是终端输出而非用户提示的终端相关标签
export const TERMINAL_OUTPUT_TAGS = [
  BASH_INPUT_TAG,
  BASH_STDOUT_TAG,
  BASH_STDERR_TAG,
  LOCAL_COMMAND_STDOUT_TAG,
  LOCAL_COMMAND_STDERR_TAG,
  LOCAL_COMMAND_CAVEAT_TAG,
] as const

export const TICK_TAG = 'tick'

// 任务通知（后台任务完成）的XML标签名称
export const TASK_NOTIFICATION_TAG = 'task-notification'
export const TASK_ID_TAG = 'task-id'
export const TOOL_USE_ID_TAG = 'tool-use-id'
export const TASK_TYPE_TAG = 'task-type'
export const OUTPUT_FILE_TAG = 'output-file'
export const STATUS_TAG = 'status'
export const SUMMARY_TAG = 'summary'
export const REASON_TAG = 'reason'
export const WORKTREE_TAG = 'worktree'
export const WORKTREE_PATH_TAG = 'worktreePath'
export const WORKTREE_BRANCH_TAG = 'worktreeBranch'

// ultraplan模式（远程并行规划会话）的XML标签名称
export const ULTRAPLAN_TAG = 'ultraplan'

// 远程/review结果（ teleport review session输出）的XML标签名称。
// 远程会话将其最终审查包装在此标签中；本地轮询器提取它。
export const REMOTE_REVIEW_TAG = 'remote-review'

// run_hunt.sh的心跳每~10秒在此标签内回显编排器的progress.json。
// 本地轮询器解析最新的任务状态行。
export const REMOTE_REVIEW_PROGRESS_TAG = 'remote-review-progress'

// 队友消息（swarm代理间通信）的XML标签名称
export const TEAMMATE_MESSAGE_TAG = 'teammate-message'

// 外部通道消息的XML标签名称
export const CHANNEL_MESSAGE_TAG = 'channel-message'
export const CHANNEL_TAG = 'channel'

// 跨会话UDS消息（另一个Claude会话的收件箱）的XML标签名称
export const CROSS_SESSION_MESSAGE_TAG = 'cross-session-message'

// 包装fork子级第一条消息中规则/格式样板的XML标签。
// 让转录渲染器折叠样板并只显示指令。
export const FORK_BOILERPLATE_TAG = 'fork-boilerplate'
// 指令文本前的前缀，由渲染器剥离。保持同步
// 在buildChildMessage（生成）和UserForkBoilerplateMessage（解析）之间。
export const FORK_DIRECTIVE_PREFIX = 'Your directive: '

// 请求帮助的斜杠命令的常见参数模式
export const COMMON_HELP_ARGS = ['help', '-h', '--help']

// 请求当前状态/信息的斜杠命令的常见参数模式
export const COMMON_INFO_ARGS = [
  'list',
  'show',
  'display',
  'current',
  'view',
  'get',
  'check',
  'describe',
  'print',
  'version',
  'about',
  'status',
  '?',
]
