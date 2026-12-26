// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

/**
 * 支持跨行拼接的终端链接与文件路径识别器（替代单行/仅认 isWrapped 的 WebLinksAddon）。
 *
 * Agent TUI（Claude Code / Codex / Pi / OpenCode 等）在窄窗口或边框容器内自行折行，
 * 写入的是显式换行 + 缩进空格或框线字符（`│`、`┃`、`>` 等），xterm buffer 中 `line.isWrapped`
 * 为 `false`。`@xterm/addon-web-links` 只拼接 `isWrapped === true` 的行，导致跨行路径被截断、
 * 续行无链接可点。
 *
 * 本模块做三件事：
 * 1. 以目标行为中心扫描前后小窗口（±6 行），逐 cell 保留 1-based 精确列映射（兼容 CJK 宽字符）；
 * 2. 识别原生 `isWrapped` 续行与 TUI 软换行（剥离左右框线与续行缩进，避开列表项/独立行/散文误拼）；
 * 3. 在拼接后的逻辑流上统一匹配 URL（`https?://`、`file://`、`file///`、`vscode://file/`）与
 *    高置信度本地路径（绝对路径 / `~/` / UNC / 带目录与扩展名的相对路径 + `:行号` / `#L行号`），
 *    并把命中的区间精确映射回目标行（纯 `isWrapped` 保持跨行连续高亮；带 TUI 缩进/框线时按当前行
 *    内容区间高亮，避免把 `│` 框线一起划下划线，且悬停/点击任意一截都传递完整拼接路径）。
 *
 * 本模块保持纯函数（零 DOM / Electron 依赖），可直接用 mock buffer 单测。
 */

import type * as TermTypes from "@xterm/xterm";

export type TermBufferCellLike = {
    getChars(): string;
    getWidth(): number;
};

export type TermBufferLineLike = {
    readonly isWrapped: boolean;
    readonly length: number;
    getCell(x: number, cell?: TermBufferCellLike): TermBufferCellLike | undefined;
    translateToString(trimRight?: boolean, startColumn?: number, endColumn?: number): string;
};

export type TermBufferLike = {
    readonly length: number;
    getLine(y: number): TermBufferLineLike | undefined;
    getNullCell(): TermBufferCellLike;
};

export type TerminalLinkCallbacks = {
    activate: (event: MouseEvent, uri: string) => void;
    hover?: (event: MouseEvent, uri: string) => void;
    leave?: () => void;
};

export type ComputedTerminalLink = {
    range: TermTypes.IBufferRange;
    text: string;
};

const MaxLookbackLines = 6;
const MaxLookaheadLines = 6;

// TUI 左右框线/引用竖线字符（绝不会出现在正常文件路径或 URL 中）。
const BoxBorderCharClass = "│┃║┆┇┊┋";
const RightBorderRe = new RegExp(`[ \\t]*[${BoxBorderCharClass}][ \\t]*$`);
const LeftGutterBorderRe = new RegExp(`^(?:[ \\t]*[${BoxBorderCharClass}▎▌])+`);

// 列表项、树枝、分隔线、shell 提示符等结构化新行起始符——绝不与上一行路径拼接。
const NewStructurePrefixRe = /^(?:[-*+•◦▪▸▹→├└┌┐┘┬┴┼─═]+(?:\s|$)|\d+[.)]\s|#{1,6}\s|[$%]\s)/;

// 续行如果是全新的绝对根/协议头，不得拼接到上一行路径末尾。
const NewRootPrefixRe =
    /^(?:https?:\/\/|file:?\/{1,3}|vscode:\/\/|mailto:|~\/|[A-Za-z]:[\\/]|\\\\|\/(?:Users|home|tmp|var|etc|opt|usr|srv|mnt|Volumes|Applications|Library|System|root|private)\/)/i;

// 明确的路径/URL 断行延续结尾（末尾是分隔符、连字符、下划线、点、冒号）。
const ExplicitContinuationTailRe = /[\\/_\-.:]$/;

// 常见文件扩展名集合：用于识别在扩展名内部折断的续行（如 `report.ht` + `ml`、`termwrap.t` + `s`）。
const KnownExtensions = new Set([
    "ts",
    "tsx",
    "js",
    "jsx",
    "mjs",
    "cjs",
    "mts",
    "cts",
    "json",
    "jsonc",
    "jsonl",
    "md",
    "mdx",
    "markdown",
    "html",
    "htm",
    "css",
    "scss",
    "less",
    "go",
    "py",
    "rs",
    "java",
    "kt",
    "swift",
    "c",
    "cc",
    "cpp",
    "h",
    "hpp",
    "cs",
    "rb",
    "php",
    "sh",
    "bash",
    "zsh",
    "ps1",
    "cmd",
    "bat",
    "yaml",
    "yml",
    "toml",
    "ini",
    "cfg",
    "conf",
    "env",
    "xml",
    "svg",
    "png",
    "jpg",
    "jpeg",
    "gif",
    "webp",
    "bmp",
    "avif",
    "ico",
    "pdf",
    "txt",
    "log",
    "csv",
    "tsv",
    "sql",
    "sqlite",
    "db",
    "lock",
    "map",
    "vue",
    "svelte",
]);

// 绝对根前缀白名单（无扩展名的目录路径只有段数 >= 3 或落在这些根下才在终端直接可点）。
const CommonPosixRootsRe =
    /^\/(?:Users|home|tmp|var|etc|opt|usr|srv|mnt|Volumes|Applications|Library|System|root|private|workspace|workspaces|app|src|data|code|projects|repos)\//;

// 避免把常见 MIME 类型误识别为相对文件路径。
const MimeTypePrefixRe = /^(?:application|text|image|audio|video|font|multipart)\//i;

// 路径/URL 候选字符边界：排除空白、常见包裹符与中文全角标点。
const NonPathChar = "\\s\"'`<>()\\[\\]{}│┃║┆┇┊┋，。；：！？（）【】「」『』《》“”‘’、…";
const UrlBodyChar = `[^${NonPathChar}]`;
// 文件路径正文允许单个反斜杠（Windows 路径），排除空白/包裹符/全角标点/通配符。
const PathChar = `[^${NonPathChar}*?|]`;
// 位置后缀：`:12` / `:12:5` / `:12-20` / `#L12` / `#L12C5-L20` / `(12,5)`。
const LocationSuffix = `(?:(?::\\d+(?::\\d+|-\\d+)?)|(?:#L\\d+(?:C\\d+)?(?:-L?\\d+)?)|(?:\\(\\d+(?:,\\d+)?\\)))`;
// 有效文件扩展名：以英文字母开头，排除 `HTTP/1.1`、`v1.2`、`1.5/2` 等纯数字/版本串。
const FileExtension = `\\.[A-Za-z][A-Za-z0-9]{0,9}`;
// 匹配起始前瞻：不能紧贴 ASCII 字母/数字/下划线/点/斜杠，但允许紧贴中文字符或标点/空白。
const PathStartBoundary = `(?<![A-Za-z0-9_./\\\\+:-])`;

/**
 * 统一匹配候选（按优先级排列）：
 * 1. 显式 URL：`https?://...`、`file://...`、`file///...`、`file:/...`、`vscode://file/...`
 * 2. Windows 盘符路径：`E:/...`、`E:\...`
 * 3. UNC 路径：`\\server\share\...`
 * 4. Home 路径：`~/...`
 * 5. POSIX 绝对路径：`/Users/...` 或 `/dir/file.ext`
 * 6. 带目录分隔符与有效扩展名的相对路径：`frontend/app/view/term/termwrap.ts:197`、`./README.md`
 *
 * 注意：URL 与绝对路径的后缀匹配会在后处理中再按平衡括号、尾随标点与 CJK 紧贴散文做精确裁剪。
 */
const UnifiedTerminalLinkSource = [
    // 1. 显式 scheme URL（含脏协议 file///、file:/ 与 vscode://file/）
    `(?<![A-Za-z0-9+.-])(?:(?:https?|HTTPS?):\\/{2}|vscode:\\/\\/file\\/|file:\\/{1,3}|file\\/{2,3})${UrlBodyChar}+`,
    // 2. Windows 盘符绝对路径（至少有一级路径段）
    `(?<![A-Za-z0-9_./\\\\:-])[A-Za-z]:[\\\\/]${PathChar}+${LocationSuffix}?`,
    // 3. Windows UNC 路径
    `(?<![A-Za-z0-9_./\\\\:-])\\\\\\\\[A-Za-z0-9._-]+\\\\${PathChar}+${LocationSuffix}?`,
    // 4. Home 路径
    `${PathStartBoundary}~\\/${PathChar}+${LocationSuffix}?`,
    // 5. POSIX 绝对路径（必须有两段以上或带扩展名；后处理做进一步精度校验）
    `${PathStartBoundary}\\/(?:${PathChar}+\\/)*${PathChar}+${LocationSuffix}?`,
    // 6. 相对文件路径（必须含 `/` 或 `\` 且以合法文件扩展名 + 可选位置后缀收尾；
    // 首段必须以 ASCII 路径字符开头，防止紧贴在前的中文散文如 `已修改frontend/a.ts` 被吞入首段）
    `${PathStartBoundary}(?:\\.{1,2}[\\\\/]|[A-Za-z0-9._@-][^${NonPathChar}:*?\\\\/\\u3400-\\u9fff\\uf900-\\ufaff]*[\\\\/])(?:[^${NonPathChar}:*?\\\\/]+[\\\\/])*[^${NonPathChar}:*?\\\\/]+${FileExtension}${LocationSuffix}?`,
].join("|");

const UnifiedTerminalLinkRe = new RegExp(UnifiedTerminalLinkSource, "g");

const CjkCharRe = /[\u3400-\u9fff\uf900-\ufaff]/;
const WrappingOpenChars = new Set(["`", "(", "[", "{", "<", '"', "'", "「", "『", "《", "“", "‘"]);
const WrapperCloseForOpen: Record<string, string> = {
    "`": "`",
    "(": ")",
    "[": "]",
    "{": "}",
    "<": ">",
    '"': '"',
    "'": "'",
    "「": "」",
    "『": "』",
    "《": "》",
    "“": "”",
    "‘": "’",
};

type ScannedBufferLine = {
    row: number;
    isWrapped: boolean;
    text: string;
    charStartCols: number[];
    charEndCols: number[];
    contentStart: number;
    contentEnd: number;
    hasLeftBorder: boolean;
    hasRightBorder: boolean;
    hasQuotePrefix: boolean;
    indentCols: number;
};

type StitchedCharMap = {
    row: number;
    textIndex: number;
    startCol: number;
    endCol: number;
};

type LogicalRun = {
    text: string;
    charMap: StitchedCharMap[];
    rows: number[];
    /** 是否全部由 xterm 原生 isWrapped 构成（无任何剥离的 TUI 缩进/框线）。 */
    pureTerminalWrap: boolean;
};

function scanBufferLine(buffer: TermBufferLike, row: number, reusableCell: TermBufferCellLike): ScannedBufferLine | null {
    const line = buffer.getLine(row);
    if (line == null) {
        return null;
    }

    const rawChars: string[] = [];
    const rawStartCols: number[] = [];
    const rawEndCols: number[] = [];
    let lastNonEmptyLen = 0;

    for (let col = 0; col < line.length; col++) {
        const cell = line.getCell(col, reusableCell);
        if (cell == null) {
            continue;
        }
        const width = cell.getWidth();
        if (width === 0) {
            continue;
        }
        const chars = cell.getChars();
        const textChunk = chars === "" ? " " : chars;
        const startCol = col + 1;
        const endCol = col + width;
        for (let k = 0; k < textChunk.length; k++) {
            rawChars.push(textChunk[k]);
            rawStartCols.push(startCol);
            rawEndCols.push(endCol);
        }
        if (chars !== "" && chars !== " ") {
            lastNonEmptyLen = rawChars.length;
        }
    }

    const text = rawChars.slice(0, lastNonEmptyLen).join("");
    const charStartCols = rawStartCols.slice(0, lastNonEmptyLen);
    const charEndCols = rawEndCols.slice(0, lastNonEmptyLen);

    let contentEnd = text.length;
    let hasRightBorder = false;
    const rightBorderMatch = RightBorderRe.exec(text);
    if (rightBorderMatch != null) {
        hasRightBorder = true;
        contentEnd = rightBorderMatch.index;
        while (contentEnd > 0 && (text[contentEnd - 1] === " " || text[contentEnd - 1] === "\t")) {
            contentEnd--;
        }
    }

    let contentStart = 0;
    let hasLeftBorder = false;
    let hasQuotePrefix = false;
    if (!line.isWrapped) {
        const innerPrefix = text.slice(0, contentEnd);
        const borderMatch = LeftGutterBorderRe.exec(innerPrefix);
        if (borderMatch != null) {
            hasLeftBorder = true;
            contentStart = borderMatch[0].length;
        }
        // 跳过框线后的前导空白
        while (contentStart < contentEnd && (text[contentStart] === " " || text[contentStart] === "\t")) {
            contentStart++;
        }
        if (contentStart < contentEnd && text[contentStart] === ">") {
            hasQuotePrefix = true;
        }
    }

    const indentCols = contentStart < charStartCols.length ? charStartCols[contentStart] - 1 : 0;

    return {
        row,
        isWrapped: line.isWrapped,
        text,
        charStartCols,
        charEndCols,
        contentStart,
        contentEnd,
        hasLeftBorder,
        hasRightBorder,
        hasQuotePrefix,
        indentCols,
    };
}

/**
 * 提取某段文本末尾正在进行的路径/URL 片段及其未闭合包裹符（如有）。
 */
function extractTrailingPathCandidate(text: string): {
    token: string;
    unclosedWrapper: string | null;
} | null {
    if (text.length === 0) {
        return null;
    }
    const lastChar = text[text.length - 1];
    if (/\s/.test(lastChar)) {
        return null;
    }
    // 末尾已明显闭合（反引号、括号、句号/逗号/分号等）则不再跨行续接。
    if ("`'\"')]}»…，。；：！？）】」』》｝,!?;".includes(lastChar)) {
        return null;
    }

    // 向前扫描当前 token，直到遇到空白、中文全角标点、包裹符或框线。
    let start = text.length - 1;
    while (start > 0) {
        const ch = text[start - 1];
        if (/[\s"'`()[\]{}<>│┃║┆┇┊┋，。；：！？（）【】「」『』《》“”‘’、…]/.test(ch)) {
            break;
        }
        start--;
    }

    let token = text.slice(start);
    let unclosedWrapper: string | null = null;
    if (start > 0 && WrappingOpenChars.has(text[start - 1])) {
        unclosedWrapper = text[start - 1];
    }

    // 处理中文紧贴路径前缀的情况（如 `报告见file:///...`、`请查看/Users/...`、`修改frontend/app/...`）。
    const embeddedPrefixMatch =
        /(?:https?:\/\/|vscode:\/\/file\/|file:?\/{1,3}|file\/{2,3}|[A-Za-z]:[\\/]|\\\\|~\/|\/|\.{1,2}[\\/]|[A-Za-z0-9._-]+[\\/])/.exec(
            token
        );
    if (embeddedPrefixMatch != null && embeddedPrefixMatch.index > 0) {
        const before = token.slice(0, embeddedPrefixMatch.index);
        if (CjkCharRe.test(before)) {
            token = token.slice(embeddedPrefixMatch.index);
        }
    }

    if (!looksLikePathOrUrlStart(token)) {
        return null;
    }

    return { token, unclosedWrapper };
}

function looksLikePathOrUrlStart(token: string): boolean {
    if (token.length < 2) {
        return false;
    }
    if (/^(?:https?:\/\/|vscode:\/\/file\/|file:?\/{1,3}|file\/{2,3})/i.test(token)) {
        return true;
    }
    if (/^[A-Za-z]:[\\/]/.test(token)) {
        return true;
    }
    if (token.startsWith("\\\\") || token.startsWith("~/")) {
        return true;
    }
    if (token.startsWith("/") && token.length >= 2) {
        return true;
    }
    if (/^\.{1,2}[\\/]/.test(token)) {
        return true;
    }
    // 相对路径：至少包含一个 `/` 或 `\`，且斜杠前是合法目录段（排除纯数字比例 `1.5/2` 或 `and/or` 等极短词）。
    const slashIdx = token.search(/[\\/]/);
    if (slashIdx > 0) {
        const firstSeg = token.slice(0, slashIdx);
        if (/^[A-Za-z0-9._@-]+$/.test(firstSeg) && /[A-Za-z]/.test(firstSeg)) {
            if (MimeTypePrefixRe.test(token) && token.indexOf("/", slashIdx + 1) === -1) {
                return false;
            }
            return true;
        }
    }
    return false;
}

/**
 * 提取续行开头的第一个路径候选片段。
 */
function extractLeadingContinuationToken(
    line: ScannedBufferLine,
    prevHasQuote: boolean
): {
    contentStart: number;
    token: string;
    closesWrapper: string | null;
    isEntireLine: boolean;
} | null {
    let start = line.contentStart;
    // 仅当上一行同样带 `>` 引用前缀时才剥离续行的 `>`。
    if (prevHasQuote && start < line.contentEnd && line.text[start] === ">") {
        start++;
        while (start < line.contentEnd && (line.text[start] === " " || line.text[start] === "\t")) {
            start++;
        }
    }
    if (start >= line.contentEnd) {
        return null;
    }

    const rest = line.text.slice(start, line.contentEnd);
    if (NewStructurePrefixRe.test(rest) || NewRootPrefixRe.test(rest)) {
        return null;
    }

    let end = 0;
    while (end < rest.length) {
        const ch = rest[end];
        if (/[\s"'`()[\]{}<>│┃║┆┇┊┋，。；：！？（）【】「」『』《》“”‘’、…]/.test(ch)) {
            break;
        }
        end++;
    }
    if (end === 0) {
        return null;
    }

    const token = rest.slice(0, end);
    const closesWrapper = end < rest.length ? rest[end] : null;
    const isEntireLine = end === rest.length;
    return { contentStart: start, token, closesWrapper, isEntireLine };
}

function hasCompleteFileExtension(token: string): boolean {
    const withoutLoc = token.replace(/(?::\d+(?::\d+|-\d+)?|#L\d+(?:C\d+)?(?:-L?\d+)?|\(\d+(?:,\d+)?\))$/, "");
    const match = /\.([A-Za-z][A-Za-z0-9]{0,9})$/.exec(withoutLoc);
    if (match == null) {
        return false;
    }
    const ext = match[1].toLowerCase();
    // 单字符扩展名（如 `.t`）或截断扩展名（如 `.ht`）视作可能被折断，不算“确定完整”。
    if (KnownExtensions.has(ext)) {
        return true;
    }
    return ext.length >= 2 && ext.length <= 5 && /^[a-z]+$/.test(ext);
}

function completesKnownExtension(tail: string, head: string): boolean {
    const tailMatch = /\.([A-Za-z0-9]{0,5})$/.exec(tail);
    if (tailMatch == null) {
        return false;
    }
    const headExtMatch = /^([A-Za-z0-9]{1,6})(?:$|:|#L|\()/.exec(head);
    if (headExtMatch == null) {
        return false;
    }
    const combinedExt = (tailMatch[1] + headExtMatch[1]).toLowerCase();
    return KnownExtensions.has(combinedExt);
}

function looksLikePathContinuation(head: string, isEntireLine: boolean): boolean {
    // 含路径分隔符
    if (/[\\/]/.test(head)) {
        return true;
    }
    // 含文件扩展名或位置后缀（如 `mwrap.ts`、`report.html`、`.ts`、`:197`、`#L42`）
    if (
        /(?:\.[A-Za-z][A-Za-z0-9]{0,9})(?:$|:|#L|\()/.test(head) ||
        /^:\d+/.test(head) ||
        /^#L\d+/i.test(head) ||
        /^\.[A-Za-z][A-Za-z0-9]{0,9}/.test(head)
    ) {
        return true;
    }
    // 整行是一个无空格的长标识符（3+ 行超长文件名中间行），且不含纯中文散文
    if (isEntireLine && head.length >= 8 && !CjkCharRe.test(head) && /^[A-Za-z0-9._~:/%+-]+$/.test(head)) {
        return true;
    }
    return false;
}

/**
 * 判断 `nextLine` 的开头内容是否应无缝拼接到当前逻辑运行流末尾。
 */
function shouldStitchNextLine(
    currentRunText: string,
    prevLine: ScannedBufferLine,
    nextLine: ScannedBufferLine
): { stitch: boolean; nextContentStart: number; isPureWrap: boolean } {
    // 1. xterm 原生软换行：无条件直接续接（保留精确列映射）。
    if (nextLine.isWrapped) {
        return { stitch: true, nextContentStart: 0, isPureWrap: true };
    }

    // 2. 否则是 TUI 显式换行（isWrapped === false）：必须同时满足上一行末尾是未闭合路径 + 下一行开头是合法续段。
    const trailing = extractTrailingPathCandidate(currentRunText);
    if (trailing == null) {
        return { stitch: false, nextContentStart: nextLine.contentStart, isPureWrap: false };
    }

    const leading = extractLeadingContinuationToken(nextLine, prevLine.hasQuotePrefix);
    if (leading == null) {
        return { stitch: false, nextContentStart: nextLine.contentStart, isPureWrap: false };
    }

    const { token: tail, unclosedWrapper } = trailing;
    const { token: head, closesWrapper, isEntireLine, contentStart: nextContentStart } = leading;

    // 续行以中文字符开头时，只有明确带分隔符/扩展名或闭合包裹符才允许拼，防止把下一行中文说明粘到路径后面。
    if (CjkCharRe.test(head[0])) {
        const validCjkCont =
            /[\\/]/.test(head) ||
            /(?:\.[A-Za-z][A-Za-z0-9]{0,9})(?:$|:|#L|\()/.test(head) ||
            (unclosedWrapper != null && closesWrapper === WrapperCloseForOpen[unclosedWrapper]);
        if (!validCjkCont) {
            return { stitch: false, nextContentStart, isPureWrap: false };
        }
    }

    // 情况 A：上一行已有未闭合的包裹符（如 `` `frontend/app/... ``），下一行闭合了它。
    if (unclosedWrapper != null && closesWrapper === WrapperCloseForOpen[unclosedWrapper]) {
        return { stitch: true, nextContentStart, isPureWrap: false };
    }

    // 情况 B：上一行已经是完整的文件名（带扩展名，如 `termwrap.ts`）。
    // 为防把竖排文件列表误拼成一条，仅在以下明确延续形态时允许拼接：
    // - 续行以 `:行号` / `#L行号` / `.次级扩展名` 开头（如 `.test` + `.ts`、`a.ts` + `:12`）
    // - 或者 `tail + head` 拼出一个已知扩展名（如 `report.ht` + `ml`、`a.t` + `s`）
    if (hasCompleteFileExtension(tail)) {
        if (
            /^:\d+/.test(head) ||
            /^#L\d+/i.test(head) ||
            /^\.[A-Za-z][A-Za-z0-9]{0,9}/.test(head) ||
            completesKnownExtension(tail, head)
        ) {
            return { stitch: true, nextContentStart, isPureWrap: false };
        }
        return { stitch: false, nextContentStart, isPureWrap: false };
    }

    // 情况 C：上一行以明确续行字符收尾（`/`、`\`、`-`、`_`、`.`、`:`）。
    if (ExplicitContinuationTailRe.test(tail)) {
        if (completesKnownExtension(tail, head) || looksLikePathContinuation(head, isEntireLine)) {
            return { stitch: true, nextContentStart, isPureWrap: false };
        }
        // `foo/` + `bar`（目录末段或长路径最后一段，只要不是中文散文且无空格或以路径字符构成）
        if (
            (tail.endsWith("/") || tail.endsWith("\\") || tail.endsWith("-")) &&
            !CjkCharRe.test(head) &&
            /^[A-Za-z0-9._~:%+-]+$/.test(head) &&
            (isEntireLine || nextLine.indentCols > prevLine.indentCols || prevLine.hasRightBorder)
        ) {
            return { stitch: true, nextContentStart, isPureWrap: false };
        }
        return { stitch: false, nextContentStart, isPureWrap: false };
    }

    // 情况 D：单词/段中间折断（如 `.../docs/ans` + `wers/report.html`、`.../snor` + `keling/a.ts`、`report.ht` + `ml`）。
    if (completesKnownExtension(tail, head) || looksLikePathContinuation(head, isEntireLine)) {
        return { stitch: true, nextContentStart, isPureWrap: false };
    }

    return { stitch: false, nextContentStart, isPureWrap: false };
}

function appendLineSliceToRun(
    run: LogicalRun,
    line: ScannedBufferLine,
    startIdx: number,
    endIdx: number
): void {
    const slice = line.text.slice(startIdx, endIdx);
    if (slice.length === 0) {
        return;
    }
    run.text += slice;
    for (let i = startIdx; i < endIdx; i++) {
        run.charMap.push({
            row: line.row,
            textIndex: i,
            startCol: line.charStartCols[i],
            endCol: line.charEndCols[i],
        });
    }
    if (run.rows[run.rows.length - 1] !== line.row) {
        run.rows.push(line.row);
    }
}

function buildLogicalRuns(lines: ScannedBufferLine[]): LogicalRun[] {
    const runs: LogicalRun[] = [];
    let currentRun: LogicalRun | null = null;
    let prevLine: ScannedBufferLine | null = null;

    for (const line of lines) {
        if (currentRun != null && prevLine != null) {
            const decision = shouldStitchNextLine(currentRun.text, prevLine, line);
            if (decision.stitch) {
                if (!decision.isPureWrap) {
                    currentRun.pureTerminalWrap = false;
                }
                appendLineSliceToRun(currentRun, line, decision.nextContentStart, line.contentEnd);
                prevLine = line;
                continue;
            }
        }

        // 开启新的逻辑运行流
        const newRun: LogicalRun = {
            text: "",
            charMap: [],
            rows: [],
            pureTerminalWrap: true,
        };
        const startIdx = line.isWrapped ? 0 : line.contentStart;
        if (startIdx > 0 || line.hasRightBorder) {
            newRun.pureTerminalWrap = false;
        }
        appendLineSliceToRun(newRun, line, startIdx, line.contentEnd);
        runs.push(newRun);
        currentRun = newRun;
        prevLine = line;
    }

    return runs;
}

/**
 * 裁剪匹配结果的尾随标点、不平衡括号与紧贴在扩展名/行号后的中文散文。
 */
function trimMatchedCandidate(raw: string): string {
    let text = raw;

    // 1. 裁剪紧贴在 `.ext` 或 `:line(:col)` 之后的中文散文（如 `termwrap.ts:197中的逻辑` → `termwrap.ts:197`）。
    const cjkAfterFileMatch = new RegExp(
        `^(.+?${FileExtension}${LocationSuffix}?)([\u3400-\u9fff\uf900-\ufaff].*)$`
    ).exec(text);
    if (cjkAfterFileMatch != null && !/[\\/]/.test(cjkAfterFileMatch[2])) {
        text = cjkAfterFileMatch[1];
    }

    // 2. 裁剪尾随句末标点（保留平衡的括号，如 `file.ts(12,4)` 或 `https://en.wikipedia.org/wiki/Foo_(bar)`）。
    while (text.length > 0) {
        const last = text[text.length - 1];
        if (last === ")") {
            const opens = (text.match(/\(/g) ?? []).length;
            const closes = (text.match(/\)/g) ?? []).length;
            if (closes > opens) {
                text = text.slice(0, -1);
                continue;
            }
            break;
        }
        if (".,;:!?]}»…，。；：！？）】」』》｝\"'`".includes(last)) {
            text = text.slice(0, -1);
            continue;
        }
        break;
    }

    return text;
}

/**
 * 高置信度过滤：剔除误命中（纯版本号、日期、MIME、浅层 `/a/b` 等），
 * 仅放行真实 URL 或可打开的本地文件/目录路径。
 */
function isValidTerminalLinkCandidate(candidate: string): boolean {
    if (candidate.length < 3) {
        return false;
    }

    // 1. 显式 scheme：http(s) / file / vscode://file
    if (/^https?:\/\//i.test(candidate)) {
        try {
            const url = new URL(candidate);
            return (url.protocol === "http:" || url.protocol === "https:") && url.hostname.length > 0;
        } catch {
            return false;
        }
    }
    if (/^(?:file:\/{1,3}|file\/{2,3}|vscode:\/\/file\/)/i.test(candidate)) {
        const afterScheme = candidate.replace(/^(?:file:\/{1,3}|file\/{2,3}|vscode:\/\/file\/)/i, "");
        return afterScheme.length >= 2 && /[A-Za-z0-9\u3400-\u9fff]/.test(afterScheme);
    }

    // 剥离位置后缀用于路径结构检验
    const pathPart = candidate.replace(/(?::\d+(?::\d+|-\d+)?|#L\d+(?:C\d+)?(?:-L?\d+)?|\(\d+(?:,\d+)?\))$/, "");
    const normalized = pathPart.replace(/\\/g, "/");
    const segments = normalized.split("/").filter(Boolean);
    if (segments.length === 0) {
        return false;
    }
    const lastSeg = segments[segments.length - 1];
    const hasExtension = new RegExp(`${FileExtension}$`).test(lastSeg);

    // 2. Windows 盘符绝对路径（`E:/...` 或 `E:\...`）
    if (/^[A-Za-z]:\//.test(normalized)) {
        // 至少有盘符 + 一段（有扩展名或两段目录）
        return hasExtension ? segments.length >= 2 : segments.length >= 3;
    }

    // 3. UNC 路径（`\\server\share\...`）
    if (candidate.startsWith("\\\\")) {
        return segments.length >= 2;
    }

    // 4. Home 路径（`~/...`）
    if (normalized.startsWith("~/")) {
        return hasExtension ? segments.length >= 2 : segments.length >= 3;
    }

    // 5. POSIX 绝对路径（`/Users/...` 或 `/dir/file.ext`）
    if (normalized.startsWith("/")) {
        if (hasExtension) {
            return segments.length >= 2;
        }
        return CommonPosixRootsRe.test(normalized) ? segments.length >= 2 : segments.length >= 3;
    }

    // 6. 相对路径：必须含至少一个路径分隔符 + 有效扩展名 + 排除 MIME 类型和纯数字段
    if (!hasExtension || segments.length < 2) {
        return false;
    }
    if (MimeTypePrefixRe.test(normalized) && segments.length === 2) {
        return false;
    }
    // 排除类似 `v1.0/foo.bar` 之外的纯数字前缀如 `2026/11.md` 仍合理，但排除 `1.5/2`（已在 hasExtension 挡掉）。
    return true;
}

/**
 * 为指定 1-based buffer 行计算所有可点击链接（含跨行拼接结果）。
 */
export function computeWrappedTerminalLinks(
    buffer: TermBufferLike,
    bufferLineNumber: number
): ComputedTerminalLink[] {
    const targetRow = bufferLineNumber - 1;
    if (targetRow < 0 || targetRow >= buffer.length) {
        return [];
    }

    const startRow = Math.max(0, targetRow - MaxLookbackLines);
    const endRow = Math.min(buffer.length - 1, targetRow + MaxLookaheadLines);
    const reusableCell = buffer.getNullCell();
    const scannedLines: ScannedBufferLine[] = [];

    for (let row = startRow; row <= endRow; row++) {
        const scanned = scanBufferLine(buffer, row, reusableCell);
        if (scanned != null) {
            scannedLines.push(scanned);
        }
    }

    const runs = buildLogicalRuns(scannedLines);
    const results: ComputedTerminalLink[] = [];

    for (const run of runs) {
        if (!run.rows.includes(targetRow) || run.text.length === 0) {
            continue;
        }

        const regex = new RegExp(UnifiedTerminalLinkRe.source, "g");
        let match: RegExpExecArray | null;
        while ((match = regex.exec(run.text)) != null) {
            const rawMatch = match[0];
            const trimmed = trimMatchedCandidate(rawMatch);
            if (trimmed.length === 0 || !isValidTerminalLinkCandidate(trimmed)) {
                continue;
            }

            const startIdx = match.index;
            const endIdx = startIdx + trimmed.length - 1;
            const startCell = run.charMap[startIdx];
            const endCell = run.charMap[endIdx];
            if (startCell == null || endCell == null) {
                continue;
            }

            // 只有真正覆盖到 targetRow 的链接才需要返回。
            let targetSegStart: StitchedCharMap | null = null;
            let targetSegEnd: StitchedCharMap | null = null;
            for (let i = startIdx; i <= endIdx; i++) {
                const entry = run.charMap[i];
                if (entry.row === targetRow) {
                    if (targetSegStart == null) {
                        targetSegStart = entry;
                    }
                    targetSegEnd = entry;
                }
            }
            if (targetSegStart == null || targetSegEnd == null) {
                continue;
            }

            // 单行匹配或纯 xterm isWrapped（无剥离的 TUI 缩进/框线）：返回完整连续区间；
            // 带 TUI 缩进/框线的跨行匹配：返回当前行精确区间，避免下划线穿过框线 `│` 或左侧空白，
            // 且 `text` 始终是完整拼接后的路径。
            const isSingleRow = startCell.row === endCell.row;
            const range: TermTypes.IBufferRange =
                isSingleRow || run.pureTerminalWrap
                    ? {
                          start: { x: startCell.startCol, y: startCell.row + 1 },
                          end: { x: endCell.endCol, y: endCell.row + 1 },
                      }
                    : {
                          start: { x: targetSegStart.startCol, y: targetRow + 1 },
                          end: { x: targetSegEnd.endCol, y: targetRow + 1 },
                      };

            results.push({ range, text: trimmed });
        }
    }

    return results;
}

/**
 * 创建可注册到 `terminal.registerLinkProvider(...)` 的跨行路径/链接提供器。
 */
export function createWrappedTerminalLinkProvider(
    terminal: Pick<TermTypes.Terminal, "buffer">,
    callbacks: TerminalLinkCallbacks
): TermTypes.ILinkProvider {
    return {
        provideLinks(bufferLineNumber: number, callback: (links: TermTypes.ILink[] | undefined) => void): void {
            const computed = computeWrappedTerminalLinks(terminal.buffer.active, bufferLineNumber);
            if (computed.length === 0) {
                callback(undefined);
                return;
            }
            const links: TermTypes.ILink[] = computed.map((item) => ({
                range: item.range,
                text: item.text,
                activate: (event: MouseEvent, text: string) => {
                    callbacks.activate(event, text);
                },
                hover: (event: MouseEvent, text: string) => {
                    callbacks.hover?.(event, text);
                },
                leave: () => {
                    callbacks.leave?.();
                },
            }));
            callback(links);
        },
    };
}
