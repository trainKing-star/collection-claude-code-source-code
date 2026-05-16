/**
 * Claude Code Agent SDK的沙箱类型
 *
 * 此文件是沙箱配置类型的唯一真实来源。
 * SDK和设置验证都从此处导入。
 */

import { z } from 'zod/v4'
import { lazySchema } from '../utils/lazySchema.js'

/**
 * 沙箱的网络配置模式。
 */
export const SandboxNetworkConfigSchema = lazySchema(() =>
  z
    .object({
      allowedDomains: z.array(z.string()).optional(),
      allowManagedDomainsOnly: z
        .boolean()
        .optional()
        .describe(
          '当为true（并在托管设置中设置）时，仅尊重来自托管设置的allowedDomains和WebFetch(domain:...)允许规则。 ' +
            '用户、项目、本地和标志设置域被忽略。来自所有来源的拒绝域仍然被尊重。',
        ),
      allowUnixSockets: z
        .array(z.string())
        .optional()
        .describe(
          '仅适用于macOS：允许的Unix套接字路径。在Linux上被忽略（seccomp无法按路径过滤）。',
        ),
      allowAllUnixSockets: z
        .boolean()
        .optional()
        .describe(
          '如果为true，允许所有Unix套接字（在两个平台上禁用阻塞）。',
        ),
      allowLocalBinding: z.boolean().optional(),
      httpProxyPort: z.number().optional(),
      socksProxyPort: z.number().optional(),
    })
    .optional(),
)

/**
 * 沙箱的文件系统配置模式。
 */
export const SandboxFilesystemConfigSchema = lazySchema(() =>
  z
    .object({
      allowWrite: z
        .array(z.string())
        .optional()
        .describe(
          '允许在沙箱内写入的额外路径。 ' +
            '与来自Edit(...)允许权限规则的路径合并。',
        ),
      denyWrite: z
        .array(z.string())
        .optional()
        .describe(
          '禁止在沙箱内写入的额外路径。 ' +
            '与来自Edit(...)拒绝权限规则的路径合并。',
        ),
      denyRead: z
        .array(z.string())
        .optional()
        .describe(
          '禁止在沙箱内读取的额外路径。 ' +
            '与来自Read(...)拒绝权限规则的路径合并。',
        ),
      allowRead: z
        .array(z.string())
        .optional()
        .describe(
          '在denyRead区域内重新允许读取的路径。 ' +
            '对于匹配的路径，优先于denyRead。',
        ),
      allowManagedReadPathsOnly: z
        .boolean()
        .optional()
        .describe(
          '当为true（在托管设置中设置）时，仅使用来自policySettings的allowRead路径。',
        ),
    })
    .optional(),
)

/**
 * 沙箱设置模式。
 */
export const SandboxSettingsSchema = lazySchema(() =>
  z
    .object({
      enabled: z.boolean().optional(),
      failIfUnavailable: z
        .boolean()
        .optional()
        .describe(
          '如果sandbox.enabled为true但沙箱无法启动（缺少依赖项、不支持的平台或平台不在enabledPlatforms中），则在启动时以错误退出。 ' +
            '当为false（默认）时，会显示警告，命令在无沙箱环境中运行。 ' +
            '适用于需要将沙箱作为硬性限制的托管设置部署。',
        ),
      // 注意：enabledPlatforms是一个通过.passthrough()读取的未记录设置
      // 它将沙箱限制在特定平台上（例如，["macos"]）。
      //
      // 添加此设置是为了解锁NVIDIA企业部署：他们希望启用
      // autoAllowBashIfSandboxed，但最初只在macOS上启用，因为Linux/WSL
      // 沙箱支持较新且未经充分测试。这允许他们设置
      // enabledPlatforms: ["macos"]以在其他平台上禁用沙箱（和自动允许）
      // 直到他们准备好扩展。
      autoAllowBashIfSandboxed: z.boolean().optional(),
      allowUnsandboxedCommands: z
        .boolean()
        .optional()
        .describe(
          '允许通过dangerouslyDisableSandbox参数在沙箱外运行命令。 ' +
            '当为false时，dangerouslyDisableSandbox参数被完全忽略，所有命令必须在沙箱中运行。 ' +
            '默认值：true。',
        ),
      network: SandboxNetworkConfigSchema(),
      filesystem: SandboxFilesystemConfigSchema(),
      ignoreViolations: z.record(z.string(), z.array(z.string())).optional(),
      enableWeakerNestedSandbox: z.boolean().optional(),
      enableWeakerNetworkIsolation: z
        .boolean()
        .optional()
        .describe(
          '仅适用于macOS：允许在沙箱中访问com.apple.trustd.agent。 ' +
            '当使用带有MITM代理和自定义CA的httpProxyPort时，基于Go的CLI工具（gh、gcloud、terraform等）需要验证TLS证书。 ' +
            '**降低安全性** — 通过trustd服务打开潜在的数据渗透向量。默认值：false',
        ),
      excludedCommands: z.array(z.string()).optional(),
      ripgrep: z
        .object({
          command: z.string(),
          args: z.array(z.string()).optional(),
        })
        .optional()
        .describe('用于捆绑ripgrep支持的自定义ripgrep配置'),
    })
    .passthrough(),
)

// Inferred types from schemas
export type SandboxSettings = z.infer<ReturnType<typeof SandboxSettingsSchema>>
export type SandboxNetworkConfig = NonNullable<
  z.infer<ReturnType<typeof SandboxNetworkConfigSchema>>
>
export type SandboxFilesystemConfig = NonNullable<
  z.infer<ReturnType<typeof SandboxFilesystemConfigSchema>>
>
export type SandboxIgnoreViolations = NonNullable<
  SandboxSettings['ignoreViolations']
>
