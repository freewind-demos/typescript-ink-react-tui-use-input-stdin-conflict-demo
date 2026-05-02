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
