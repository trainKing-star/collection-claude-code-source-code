import { randomUUID } from 'crypto'
import { queryModelWithStreaming } from '../services/api/claude.js'
import { autoCompactIfNeeded } from '../services/compact/autoCompact.js'
import { microcompactMessages } from '../services/compact/microCompact.js'

// -- deps

// query()的I/O依赖项。将`deps`覆盖传递到QueryParams中
// 允许测试直接注入假货，而不是每个模块使用spyOn — 最常见的
// 模拟（callModel, autocompact）目前在6-8个测试文件中
// 使用模块导入和spy样板代码进行监视。
//
// 使用`typeof fn`自动保持签名与实际实现同步。
// 此文件导入真实函数用于类型和生产工厂 — 导入此文件用于类型的测试
// 已经导入了query.ts（它导入了所有内容），因此没有新的
// 模块图成本。
//
// 范围有意缩小（4个依赖项）以证明模式。后续
// PR可以添加runTools, handleStopHooks, logEvent, queue ops等。
export type QueryDeps = {
  // -- model
  callModel: typeof queryModelWithStreaming

  // -- compaction
  microcompact: typeof microcompactMessages
  autocompact: typeof autoCompactIfNeeded

  // -- platform
  uuid: () => string
}

export function productionDeps(): QueryDeps {
  return {
    callModel: queryModelWithStreaming,
    microcompact: microcompactMessages,
    autocompact: autoCompactIfNeeded,
    uuid: randomUUID,
  }
}
