/**
 * Anthropic API 限制
 *
 * 这些常量定义了 Anthropic API 强制执行的服务器端限制。
 * 保持此文件无依赖，以防止循环导入。
 *
 * 最后验证时间: 2025-12-22
 * 来源: api/api/schemas/messages/blocks/ 和 api/api/config.py
 *
 * 未来规划: 参见 issue #13240 关于从服务器动态获取限制的方案。
 */

// =============================================================================
// IMAGE LIMITS
// =============================================================================

/**
 * Base64编码图片的最大尺寸（API强制执行）。
 * API会拒绝base64字符串长度超过此值的图片。
 * 注意：这是base64长度，不是原始字节。Base64会使大小增加约33%。
 */
export const API_IMAGE_MAX_BASE64_SIZE = 5 * 1024 * 1024 // 5 MB

/**
 * 编码后保持在base64限制以下的目标原始图片大小。
 * Base64编码会使大小增加4/3，因此我们推导出最大原始大小：
 * raw_size * 4/3 = base64_size → raw_size = base64_size * 3/4
 */
export const IMAGE_TARGET_RAW_SIZE = (API_IMAGE_MAX_BASE64_SIZE * 3) / 4 // 3.75 MB

/**
 * 客户端图片调整大小的最大尺寸。
 *
 * 注意：API内部会调整大于1568px的图片大小（来源：
 * encoding/full_encoding.py），但这是在服务器端处理的，不会
 * 导致错误。这些客户端限制（2000px）稍大一些，以便在有益时
 * 保持质量。
 *
 * API_IMAGE_MAX_BASE64_SIZE（5MB）是实际的硬限制，超过会导致
 * API错误。
 */
export const IMAGE_MAX_WIDTH = 2000
export const IMAGE_MAX_HEIGHT = 2000

// =============================================================================
// PDF LIMITS
// =============================================================================

/**
 * 编码后符合API请求限制的最大原始PDF文件大小。
 * API的总请求大小限制为32MB。Base64编码会使大小增加
 * 约33%（4/3），因此20MB原始大小→约27MB base64，为对话上下文留出空间。
 */
export const PDF_TARGET_RAW_SIZE = 20 * 1024 * 1024 // 20 MB

/**
 * API接受的PDF最大页数。
 */
export const API_PDF_MAX_PAGES = 100

/**
 * 超过此大小阈值的PDF将被提取为页面图像，
 * 而不是作为base64文档块发送。这仅适用于
 * 第一方API；非第一方始终使用提取。
 */
export const PDF_EXTRACT_SIZE_THRESHOLD = 3 * 1024 * 1024 // 3 MB

/**
 * 页面提取路径的最大PDF文件大小。大于
 * 此大小的PDF将被拒绝，以避免处理超大文件。
 */
export const PDF_MAX_EXTRACT_SIZE = 100 * 1024 * 1024 // 100 MB

/**
 * Read工具在单次调用中使用pages参数时将提取的最大页数。
 */
export const PDF_MAX_PAGES_PER_READ = 20

/**
 * 页数超过此值的PDF在@提及时会得到引用处理，
 * 而不是内联到上下文中。
 */
export const PDF_AT_MENTION_INLINE_THRESHOLD = 10

// =============================================================================
// MEDIA LIMITS
// =============================================================================

/**
 * 每个API请求允许的媒体项目（图片+PDF）最大数量。
 * API会以令人困惑的错误拒绝超过此限制的请求。
 * 我们在客户端进行验证，以提供清晰的错误消息。
 */
export const API_MAX_MEDIA_PER_REQUEST = 100
