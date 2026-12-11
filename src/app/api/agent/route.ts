import { streamText, convertToModelMessages, stepCountIs, type UIMessage } from 'ai'
import { createClient } from '@/lib/supabase/server'
import { openrouter, SYSTEM_PROMPT, agentTools } from '@/lib/agent-tools'
import { COSTS_CLOSED, hidesCosts } from '@/lib/hidden-costs'

export const maxDuration = 60

export async function POST(req: Request) {
  const { messages }: { messages: UIMessage[] } = await req.json()
  const supabase = await createClient()

  const { data: role } = await supabase.rpc('get_user_role')
  const closed = hidesCosts(role as string | null)

  const modelMessages = await convertToModelMessages(messages)
  const result = streamText({
    model: openrouter.chat('deepseek/deepseek-v4.1-flash'),
    system: closed ? `${SYSTEM_PROMPT}\n\n${COSTS_CLOSED} Не запрашивай их и на вопросы о них отвечай этой фразой.` : SYSTEM_PROMPT,
    messages: modelMessages,
    stopWhen: stepCountIs(12),
    tools: agentTools(supabase, closed),
  })

  return result.toUIMessageStreamResponse()
}
