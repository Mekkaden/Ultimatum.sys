import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function POST(req: Request) {
  try {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return NextResponse.json(
        { error: 'GEMINI_API_KEY is not configured on the server.' },
        { status: 500 }
      );
    }

    const body = await req.json();
    const { imageBase64, mimeType = 'image/jpeg', scanMode = 'meal' } = body || {};

    if (!imageBase64 || typeof imageBase64 !== 'string') {
      return NextResponse.json(
        { error: 'No image data provided.' },
        { status: 400 }
      );
    }

    const cleanBase64 = imageBase64.includes(',')
      ? imageBase64.split(',')[1]
      : imageBase64;

    const prompt =
      scanMode === 'label'
        ? `Read this nutrition facts label carefully. Extract the food/product name (if visible, else "Nutrition Label") and the exact calories, protein (g), carbs (g), and fats (g) per 1 serving. Also list key items or serving size note in "items". Respond ONLY with JSON.`
        : `Analyze this food/meal photo. Identify the dish and estimate realistic total calories, protein (g), carbs (g), and fats (g) for the visible serving. Give a short, clean meal name in "name", and list the detected ingredients/portions in "items" (e.g. ["Grilled chicken breast (~150g)", "Steamed white rice (~180g)"]). If the image does not contain food, set "isFood": false. Respond ONLY with JSON.`;

    const geminiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: prompt },
                {
                  inline_data: {
                    mime_type: mimeType,
                    data: cleanBase64,
                  },
                },
              ],
            },
          ],
          generationConfig: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: 'OBJECT',
              properties: {
                isFood: { type: 'BOOLEAN' },
                name: { type: 'STRING' },
                calories: { type: 'INTEGER' },
                protein: { type: 'INTEGER' },
                carbs: { type: 'INTEGER' },
                fats: { type: 'INTEGER' },
                items: {
                  type: 'ARRAY',
                  items: { type: 'STRING' },
                },
              },
              required: ['isFood', 'name', 'calories', 'protein', 'carbs', 'fats', 'items'],
            },
            temperature: 0.2,
          },
        }),
      }
    );

    if (!geminiRes.ok) {
      const errText = await geminiRes.text();
      console.error('[ai-image-scan] Gemini error:', geminiRes.status, errText);
      return NextResponse.json(
        { error: geminiRes.status === 429 ? 'AI scanner is busy right now. Please try again in a moment.' : 'Failed to analyze photo.' },
        { status: geminiRes.status === 429 ? 429 : 502 }
      );
    }

    const data = await geminiRes.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) {
      return NextResponse.json({ error: 'Empty response from AI.' }, { status: 502 });
    }

    const parsed = JSON.parse(rawText);
    if (parsed.isFood === false) {
      return NextResponse.json(
        { error: 'No food or nutrition label detected in that photo. Try a clearer shot.' },
        { status: 422 }
      );
    }

    return NextResponse.json({
      name: String(parsed.name || 'Scanned Meal').slice(0, 60),
      calories: Math.max(0, Math.round(Number(parsed.calories) || 0)),
      protein: Math.max(0, Math.round(Number(parsed.protein) || 0)),
      carbs: Math.max(0, Math.round(Number(parsed.carbs) || 0)),
      fats: Math.max(0, Math.round(Number(parsed.fats) || 0)),
      items: Array.isArray(parsed.items) ? parsed.items.slice(0, 6) : [],
    });
  } catch (err: any) {
    console.error('[ai-image-scan] Error:', err);
    return NextResponse.json(
      { error: 'Could not process image. Please try again.' },
      { status: 500 }
    );
  }
}
