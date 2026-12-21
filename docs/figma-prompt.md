Design a desktop web app UI for "Nova", a personal AI voice + chat assistant with a futuristic holographic HUD look: the feel of a sci-fi AI command console, but an original design (no film or comic-book references, logos or characters).

## Overall style
- Dark, cinematic interface: near-black navy background (#05080F) with a faint hexagon or dot grid and a soft radial glow in the centre.
- Primary accent: electric cyan (#3DE7FF); secondary accent: soft blue (#6E8BFF); warning/recording: coral red (#FF5A5F); success: green (#3FB950).
- Thin 1px glowing line work, angled corner brackets on panels, small monospace labels in uppercase (e.g. "SYS // ONLINE", "MODE: VOICE"), subtle scanline texture.
- Panels are frosted glass: rgba(20, 30, 50, 0.55) with backdrop blur and a 1px cyan border at 25% opacity.
- Typography: "Orbitron" or "Rajdhani" for the NOVA wordmark and HUD labels; "Inter" for chat text; "JetBrains Mono" for code and data readouts.
- Motion hints (show as annotations): glows pulse slowly, rings rotate, text streams in word by word.

## Desktop layout (1440 × 900)
Three zones:

1. Top HUD bar (full width, 56px)
   - Left: NOVA wordmark with a small glowing ring icon, plus a status chip with a dot: "MODEL READY" (green), "CONNECTING" (amber) or "OFFLINE" (red).
   - Centre: segmented switch "CHAT | VOICE". The active segment glows cyan.
   - Right: live clock and date in monospace, a "NEW SESSION" ghost button, and a settings gear icon.

2. Centre stage (left ~55%): the voice core
   - A large circular "core" orb (about 320px): concentric rings, thin rotating arc segments, tick marks around the outer ring, and an inner glowing sphere.
   - Below the orb, a one-line live caption of what Nova is saying or what it heard.
   - Under that, a big round mic button (72px) with the label "HOLD TO TALK / CLICK TO TALK".
   - Design these 5 states of the orb + mic as separate frames or variants:
     a. IDLE: dim cyan, slow breathing glow, caption "Standing by."
     b. LISTENING: orb turns coral red, a circular audio waveform pulses around the ring, mic button red with a stop square, caption "Listening…"
     c. TRANSCRIBING: rings spin quickly, caption "Processing speech…"
     d. THINKING: orb blue, orbiting dots, caption "Thinking…"
     e. SPEAKING: bright cyan, the waveform ripples outward in time with speech, caption shows the sentence being spoken, plus a small "STOP" button.
   - Small data readouts around the orb, like a HUD: "LATENCY 12.4s", "MODEL nova-1.7b q8", "VOICE lessac", "STT whisper-base" (monospace, 11px, 60% opacity).

3. Right panel (~45%): conversation log
   - Header: "TRANSCRIPT" label with a message count.
   - User messages: right-aligned, blue-tinted glass bubbles. Messages that were spoken have a small mic icon.
   - Nova messages: left-aligned, cyan-bordered glass cards, each with a small "VOICE" or "CHAT" tag, a "🔊 LISTEN" button, and a "COPY" button.
   - Show one streaming message in progress with a blinking cursor at the end.
   - Show one Nova message containing a code block: a dark panel with a header row showing the language name ("python") and a "COPY" button, plus syntax-highlighted code.
   - Bottom composer: a text input "Message Nova…", a small mic icon button on the left, and a cyan "SEND" button on the right; while a reply streams, the button becomes "STOP".

## Extra frames
- Empty state: the orb is centred and large, the transcript panel is collapsed, and text reads "Hello Anand. I'm Nova." with three suggestion chips: "What can you do?", "Write a Python function", "Explain SQL joins".
- Chat-focused mode (when CHAT is selected): the orb shrinks to a 64px badge in the top-left corner and the transcript expands to full width for reading long answers and code.
- Mobile (390 × 844): orb at the top (200px), transcript below, mic button floating at the bottom centre.
- Error toast: "Backend offline — start the Nova server" in coral red.

## Components to build as reusable Figma components
Status chip (3 variants), mode switch (2 states), mic button (idle / recording / disabled), message bubble (user / Nova / Nova streaming / Nova with code), code block, Listen button (idle / playing), orb (5 states), HUD readout label, ghost button, primary button.

Use auto layout everywhere, an 8px spacing grid, and name the layers clearly so the design can be turned into React components.
