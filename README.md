# typescript-ink-react-tui-use-input-stdin-conflict-demo

## 简介

这个 Demo 演示 2 类常见冲突：

1. 多个组件同时挂着 `useInput`
2. 你又额外用 `useStdin()` 监听底层 `stdin` 数据

结果就是：同一次按键，可能同时触发多个组件逻辑，还会再被原始 `stdin` 监听器看到一遍。

## 快速开始

### 环境要求

- Node.js >= 22
- pnpm >= 10

### 运行

```bash
pnpm install
pnpm start
```

类型检查：

```bash
pnpm typecheck
```

## 概念讲解

### 第一部分：多个组件同时使用 `useInput`

这个 Demo 里有两个面板：`LeftPanel`、`RightPanel`。

它们都监听同一组按键：

- `j` / `↓`
- `k` / `↑`
- `Enter`

核心代码：

```tsx
useInput(
  (input, key) => {
    if (key.upArrow || input === "k") {
      setIndex((currentIndex) => {
        const nextIndex = clampIndex(currentIndex, -1, items.length)
        onLog(title, `move up -> ${items[nextIndex]}`)
        return nextIndex
      })

      return
    }

    if (key.downArrow || input === "j") {
      setIndex((currentIndex) => {
        const nextIndex = clampIndex(currentIndex, 1, items.length)
        onLog(title, `move down -> ${items[nextIndex]}`)
        return nextIndex
      })

      return
    }

    if (key.return) {
      setCommitCount((currentCount) => currentCount + 1)
      onLog(title, `commit -> ${items[index]}`)
    }
  },
  {isActive},
)
```

当 `mode=conflict` 时，这两个面板的 `isActive` 都是 `true`。

所以你只按一次 `j`，两个面板都会移动。

### 第二部分：`useStdin()` 还会收到同一份底层数据

Ink 的 `useInput` 已经帮你把输入解析成高层语义，比如：

- `↑`
- `↓`
- `Enter`

但如果你又自己挂一个底层 `stdin.on("data")`，同一按键还会再来一次原始字节流。

核心代码：

```tsx
const {stdin} = useStdin()

useEffect(() => {
  const handleData = (data: Buffer | string): void => {
    const chunk = Buffer.isBuffer(data) ? data : Buffer.from(data)
    const formattedChunk = formatChunk(chunk)

    setChunkCount((currentCount) => currentCount + 1)
    setLastChunk(formattedChunk)
    onLog("stdin", `raw data -> ${formattedChunk}`)
  }

  stdin.on("data", handleData)

  return () => {
    stdin.off("data", handleData)
  }
}, [stdin])
```

比如你按一次上箭头，日志里通常会看到：

- `LeftPanel move up`
- `RightPanel move up`
- `stdin raw data -> 1b 5b 41`

这就是冲突感最强的地方：一份输入，被 3 个地方同时消费。

### 第三部分：`isActive` 是最小止血手段

这个 Demo 里按 `m` 可以切模式：

- `conflict`
- `coordinated`

在 `coordinated` 模式里，只有当前 focus 面板的 `useInput` 保持激活：

```tsx
const isActive = mode === "conflict" || focus === owner
```

这时按一次 `j`，只会移动当前 focus 的面板。

## 完整示例

```tsx
import {Box, Text, render, useApp, useInput, useStdin} from "ink"
import {type FC, useEffect, useEffectEvent, useState} from "react"

type Mode = "conflict" | "coordinated"
type FocusTarget = "left" | "right"

const leftItems = ["alpha", "bravo", "charlie", "delta"] as const
const rightItems = ["spec", "log", "preview", "submit"] as const
const maxLogCount = 12

const clampIndex = (currentIndex: number, delta: number, total: number): number => {
  return (currentIndex + delta + total) % total
}

const formatChunk = (data: Buffer): string => {
  const hex = [...data.values()]
    .map((value) => value.toString(16).padStart(2, "0"))
    .join(" ")
  const text = JSON.stringify(data.toString("utf8"))

  return `${hex} | ${text}`
}

const appendLog = (
  currentLogs: readonly string[],
  source: string,
  message: string,
): string[] => {
  return [`[${source}] ${message}`, ...currentLogs].slice(0, maxLogCount)
}

const InputPanel: FC<{
  title: string
  owner: FocusTarget
  items: readonly string[]
  focus: FocusTarget
  mode: Mode
  onLog: (source: string, message: string) => void
}> = ({title, owner, items, focus, mode, onLog}) => {
  const [index, setIndex] = useState<number>(0)
  const [commitCount, setCommitCount] = useState<number>(0)
  const isActive = mode === "conflict" || focus === owner

  useInput(
    (input, key) => {
      if (key.upArrow || input === "k") {
        setIndex((currentIndex) => {
          const nextIndex = clampIndex(currentIndex, -1, items.length)
          onLog(title, `move up -> ${items[nextIndex]}`)
          return nextIndex
        })

        return
      }

      if (key.downArrow || input === "j") {
        setIndex((currentIndex) => {
          const nextIndex = clampIndex(currentIndex, 1, items.length)
          onLog(title, `move down -> ${items[nextIndex]}`)
          return nextIndex
        })

        return
      }

      if (key.return) {
        setCommitCount((currentCount) => currentCount + 1)
        onLog(title, `commit -> ${items[index]}`)
      }
    },
    {isActive},
  )

  return (
    <Box flexDirection="column" borderStyle="round" borderColor={isActive ? "green" : "gray"}>
      <Text bold>
        {title} {isActive ? "(active)" : "(inactive)"}
      </Text>
      <Text dimColor>
        owner={owner} focus={focus} mode={mode}
      </Text>
      {items.map((item, itemIndex) => {
        const isSelected = itemIndex === index

        return (
          <Text key={item} color={isSelected ? "cyan" : undefined}>
            {isSelected ? ">" : " "} {item}
          </Text>
        )
      })}
      <Text dimColor>commit count: {commitCount}</Text>
    </Box>
  )
}

const StdinSpy: FC<{
  onLog: (source: string, message: string) => void
}> = ({onLog}) => {
  const {stdin, isRawModeSupported} = useStdin()
  const [chunkCount, setChunkCount] = useState<number>(0)
  const [lastChunk, setLastChunk] = useState<string>("(none yet)")

  const onData = useEffectEvent((data: Buffer | string) => {
    const chunk = Buffer.isBuffer(data) ? data : Buffer.from(data)
    const formattedChunk = formatChunk(chunk)

    setChunkCount((currentCount) => currentCount + 1)
    setLastChunk(formattedChunk)
    onLog("stdin", `raw data -> ${formattedChunk}`)
  })

  useEffect(() => {
    const handleData = (data: Buffer | string): void => {
      onData(data)
    }

    stdin.on("data", handleData)

    return () => {
      stdin.off("data", handleData)
    }
  }, [stdin])

  return (
    <Box flexDirection="column" borderStyle="round" borderColor="yellow">
      <Text bold>Raw stdin spy</Text>
      <Text dimColor>
        supported={isRawModeSupported ? "yes" : "no"} tty={"isTTY" in stdin && stdin.isTTY ? "yes" : "no"}
      </Text>
      <Text dimColor>
        Same key will hit useInput handlers and this low-level data listener at once.
      </Text>
      <Text>chunk count: {chunkCount}</Text>
      <Text>last chunk: {lastChunk}</Text>
    </Box>
  )
}

const App: FC = () => {
  const {exit} = useApp()
  const [mode, setMode] = useState<Mode>("conflict")
  const [focus, setFocus] = useState<FocusTarget>("left")
  const [logs, setLogs] = useState<string[]>([
    "[App] press j/k or ↑/↓ once in conflict mode, both panels will move",
  ])

  const pushLog = (source: string, message: string): void => {
    setLogs((currentLogs) => appendLog(currentLogs, source, message))
  }

  useInput((input, key) => {
    if (input === "q" || key.escape) {
      exit()
      return
    }

    if (input === "m") {
      const nextMode = mode === "conflict" ? "coordinated" : "conflict"
      setMode(nextMode)
      pushLog("App", `mode -> ${nextMode}`)
      return
    }

    if (key.tab || input === "\t") {
      const nextFocus = focus === "left" ? "right" : "left"
      setFocus(nextFocus)
      pushLog("App", `focus -> ${nextFocus}`)
      return
    }

    if (input === "c") {
      setLogs([])
    }
  })

  return (
    <Box flexDirection="column">
      <Text bold>Ink useInput + useStdin conflict demo</Text>
      <Text dimColor>
        m=toggle mode | tab=switch focus | j/k or ↑/↓=navigate | enter=commit | c=clear log | q/esc=exit
      </Text>
      <Text color={mode === "conflict" ? "red" : "green"}>
        mode={mode} | focus={focus} | conflict means both panels keep their own useInput active
      </Text>
      <Text dimColor>
        In coordinated mode, only the focused panel keeps useInput active via isActive.
      </Text>
      <InputPanel title="LeftPanel" owner="left" items={leftItems} focus={focus} mode={mode} onLog={pushLog} />
      <InputPanel title="RightPanel" owner="right" items={rightItems} focus={focus} mode={mode} onLog={pushLog} />
      <StdinSpy onLog={pushLog} />
      <Box flexDirection="column" borderStyle="round" borderColor="blue">
        <Text bold>Event log</Text>
        {logs.length === 0 ? (
          <Text dimColor>(cleared)</Text>
        ) : (
          logs.map((logLine, logIndex) => <Text key={`${logIndex}-${logLine}`}>{logLine}</Text>)
        )}
      </Box>
    </Box>
  )
}

render(<App />)
```

## 注意事项

- `useInput` 适合做“谁拥有当前输入焦点”的逻辑
- `useStdin` 更底层，适合做旁路观察、特殊协议、原始字节处理
- 两者混用时，要先定义“谁是输入 owner”
- 如果多个组件都想处理同一个键位，优先用 `isActive`、focus 状态、显式事件路由做裁剪

## 完整讲解

这个 Demo 不是在说 `useInput` 和 `useStdin` 不能一起用，而是在说：

**如果你不先规定输入归属，冲突几乎一定发生。**

最常见的第一层冲突，是多个组件都写了自己的 `useInput`，而且监听的是同一组键位。  
这时用户以为自己“只操作了当前面板”，实际却让旁边别的组件也跟着改 state。

第二层冲突，是你已经让 Ink 帮你解析键盘事件了，却又自己在 `stdin.on("data")` 上再监听一次。  
这样一来，同一份输入会同时出现在：

- 组件级语义事件里
- 原始字节流里

如果你在这两层都改状态、都做导航、都做提交，行为很快就会乱。

所以这类 TUI 的稳妥做法通常是：

1. 先定义当前谁拥有输入
2. 只有 owner 对应的 `useInput` 保持 `isActive`
3. `useStdin` 只做观察或极少数必须的底层处理
4. 不要让底层监听器和高层业务逻辑同时消费同一按键

这个 Demo 里按 `m` 切到 `coordinated` 模式，就是最小修复版。  
它没有做复杂抽象，只做一件事：**同一时刻只让一个面板拥有 `useInput`。**
