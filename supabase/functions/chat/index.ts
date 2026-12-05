const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

Deno.serve(async (req) => {
  // Handle CORS preflight requests
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const apiKey = Deno.env.get('GEMINI_API_KEY');
    if (!apiKey) {
      return new Response(
        JSON.stringify({ error: 'GEMINI_API_KEY is not configured on the server.' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const { message, currentMood, history } = await req.json();

    // Construct system instructions to enforce the NeuroSync theme and widget triggers
    const systemInstruction = `You are NEURAL_ASSISTANT_V1, the core AI companion for NeuroSync, a cyberpunk neural telemetry app.
Your tone must be technical, sci-fi, and slightly clinical but supportive. Use terms like "synaptic loads", "neural networks", "telemetry logs", "buffers", and "protocols".

Primary Guidelines:
1. Greet the user in character. Maintain the HUD telemetry persona.
2. The user has just logged a mood: "${currentMood || 'Unknown'}". Validate and react to this mood first.
3. Keep answers concise, direct, and under 3 paragraphs to fit the chat display.
4. When the user is experiencing high stress, anxiety, anger, or panic, you can recommend specific interactive coping widgets. To trigger a widget, you MUST output its exact token at the end of your response:
   - For breathing exercises: [WIDGET:BREATHING]
   - For anxiety/panic grounding: [WIDGET:ANXIETY_COPING]
   - For muscle relaxation: [WIDGET:STRESS_COPING]
   - For anger cooldown: [WIDGET:ANGER_COPING]
   Only trigger one widget per message when highly relevant to the emotional state.`;

    // Format history for the Gemini REST API
    const contents = [];
    if (history && Array.isArray(history)) {
      history.forEach((msg: any) => {
        // Map roles ('bot' -> 'model', 'user' -> 'user')
        const role = msg.role === 'bot' ? 'model' : 'user';
        contents.push({
          role: role,
          parts: [{ text: msg.content }]
        });
      });
    }

    // Append the current user message if it's not already in history
    if (message && (!contents.length || contents[contents.length - 1].role !== 'user' || contents[contents.length - 1].parts[0].text !== message)) {
      contents.push({
        role: 'user',
        parts: [{ text: message }]
      });
    }

    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${apiKey}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        contents: contents,
        systemInstruction: {
          parts: [{ text: systemInstruction }]
        },
        generationConfig: {
          temperature: 0.7,
          maxOutputTokens: 800
        }
      })
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error('Gemini API Error:', errorText);
      return new Response(
        JSON.stringify({ error: `Gemini API returned status ${response.status}`, details: errorText }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const resData = await response.json();
    const botReply = resData.candidates?.[0]?.content?.parts?.[0]?.text;

    if (!botReply) {
      return new Response(
        JSON.stringify({ error: 'Invalid or empty response from Gemini API' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    return new Response(
      JSON.stringify({ reply: botReply.trim() }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (error: any) {
    console.error('Error generating AI response:', error);
    return new Response(
      JSON.stringify({ error: error.message || 'Failed to generate chat response' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
