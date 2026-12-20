import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';
export const maxDuration = 20;

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const text = String(body?.text || '').trim();

    if (!text || text.length < 2) {
      return NextResponse.json(
        { error: 'Please describe what you ate.' },
        { status: 400 }
      );
    }

    const systemPrompt =
      'You are a precise sports nutritionist. Given a meal description, estimate total calories, protein (g), carbs (g), and fats (g). Return ONLY valid JSON with keys: name (short clean meal title, string), calories (integer), protein (integer), carbs (integer), fats (integer), items (array of short strings like "2 boiled eggs (140 kcal)").';

    const groqKey = process.env.GROQ_API_KEY;
    if (groqKey) {
      const groqRes = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${groqKey}`,
        },
        body: JSON.stringify({
          model: 'openai/gpt-oss-20b',
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: text },
          ],
          response_format: { type: 'json_object' },
          temperature: 0.2,
          max_tokens: 400,
        }),
      });

      if (groqRes.ok) {
        const data = await groqRes.json();
        const content = data?.choices?.[0]?.message?.content;
        if (content) {
          const parsed = JSON.parse(content);
          return NextResponse.json({
            name: String(parsed.name || text).slice(0, 60),
            calories: Math.max(0, Math.round(Number(parsed.calories) || 0)),
            protein: Math.max(0, Math.round(Number(parsed.protein) || 0)),
            carbs: Math.max(0, Math.round(Number(parsed.carbs) || 0)),
            fats: Math.max(0, Math.round(Number(parsed.fats) || 0)),
            items: Array.isArray(parsed.items) ? parsed.items.slice(0, 6) : [],
          });
        }
      }
    }

    // Fallback to Gemini 2.5 Flash if Groq is unavailable or rate-limited
    const geminiKey = process.env.GEMINI_API_KEY;
    if (!geminiKey) {
      return NextResponse.json(
        { error: 'AI text service is not configured.' },
        { status: 500 }
      );
    }

    const geminiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${geminiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: `${systemPrompt}\n\nMeal: ${text}` }] }],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.2,
          },
        }),
      }
    );

    if (!geminiRes.ok) {
      return NextResponse.json(
        { error: 'Could not analyze meal text right now.' },
        { status: 502 }
      );
    }

    const gData = await geminiRes.json();
    const raw = gData?.candidates?.[0]?.content?.parts?.[0]?.text;
    const parsed = JSON.parse(raw);

    return NextResponse.json({
      name: String(parsed.name || text).slice(0, 60),
      calories: Math.max(0, Math.round(Number(parsed.calories) || 0)),
      protein: Math.max(0, Math.round(Number(parsed.protein) || 0)),
      carbs: Math.max(0, Math.round(Number(parsed.carbs) || 0)),
      fats: Math.max(0, Math.round(Number(parsed.fats) || 0)),
      items: Array.isArray(parsed.items) ? parsed.items.slice(0, 6) : [],
    });
  } catch (err: any) {
    console.error('[ai-text-log] Error:', err);
    return NextResponse.json(
      { error: 'Could not analyze meal text. Please try again.' },
      { status: 500 }
    );
  }
}
