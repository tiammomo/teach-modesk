import * as React from 'react'
import * as deskUI from '../packages/web/state'
import {
  Layers,
  Database,
  SquareTerminal,
  GitBranch,
  Container,
  Braces,
  Network,
  Logs,
  Layers3,
  Workflow,
  ReceiptText,
  Activity,
  Blocks,
  Gpu,
  ScanLine,
  Film,
  Orbit,
  ScanSearch,
  Brain,
  MessagesSquare,
} from 'lucide-react'

export default deskUI.view(
  'Symbol',
  ($input, $send) => {
    const icons = {
      Layers,
      Database,
      SquareTerminal,
      GitBranch,
      Container,
      Braces,
      Network,
      Logs,
      Layers3,
      Workflow,
      ReceiptText,
      Activity,
      Blocks,
      Gpu,
      ScanLine,
      Film,
      Orbit,
      ScanSearch,
      Brain,
      MessagesSquare,
    }
    return () => (
      <>
        <deskUI.Dynamic
          {...deskUI.attributeProps($input)}
          as={icons[$input.name]}
          size={$input.size}
          strokeWidth={1.95}
          aria-hidden={'true'}
        />
      </>
    )
  },
  () => ({ size: 22 }),
)
