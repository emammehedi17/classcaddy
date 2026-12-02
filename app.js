// Import necessary functions from Firebase SDK
        import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js";
        import { getAuth, onAuthStateChanged, signInWithPopup, GoogleAuthProvider, signOut, updateProfile, signInWithCustomToken, signInAnonymously, getRedirectResult, signInWithRedirect } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js";
        import { initializeFirestore, setDoc, doc, getDoc, getDocFromServer, collection, query, getDocs, getDocsFromServer, onSnapshot, addDoc, updateDoc, deleteDoc, arrayUnion, arrayRemove, writeBatch, Timestamp, where, orderBy, setLogLevel, documentId } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js";
        import 'katex/dist/katex.min.css';
        import { McqImportWorkspace } from './mcq-engine/import-workspace.js';
        import {
            normalizeMcqItem,
            toStorageMcqList,
            isOptionCorrect,
            isUserSelectionCorrect,
            getCanonicalCorrectIndex,
            htmlToPlainText,
            computeFingerprint,
            normalizeCompareText
        } from './mcq-engine/schema.js';
        import {
            renderRichHtmlString,
            renderMcqFieldHtml,
            formatMcqsForClipboardPlain
        } from './mcq-engine/renderer.js';
        import { parsePlainTextMcqs } from './mcq-engine/parsers/text-parser.js';
		
        // --- Firebase Configuration ---
        setLogLevel('debug'); // Keep debug logging enabled for now

        // PASTE YOUR ACTUAL FIREBASE CONFIG HERE:
        const firebaseConfig = {
          apiKey: "AIzaSyAj7MDnrnzKUO73BXG0jeM-uBGrAH3XiAY", // <-- YOUR ACTUAL KEY
          authDomain: "study-plan17.firebaseapp.com", // <-- YOURS
          projectId: "study-plan17", // <-- YOURS
          storageBucket: "study-plan17.appspot.com", // <-- YOURS
          messagingSenderId: "394648483332", // <-- YOURS
          appId: "1:394648483332:web:31c0d7a8b3f7065ce4e751", // <-- YOURS
          measurementId: "G-61TH4D55J3" // <-- YOURS (Optional)
        };

        const appId = typeof __app_id !== 'undefined' ? __app_id : firebaseConfig.projectId; // Use projectId as fallback app identifier if __app_id is missing
        window._appId = appId;

        console.log("Using manually added Firebase config:", firebaseConfig); // Log that manual config is used


        // Initialize Firebase
        let app;
        let auth;
        let db;
        let googleProvider;

        try {
            app = initializeApp(firebaseConfig);
            auth = getAuth(app);

            // Instant-load local persistence (IndexedDB) has been REMOVED.
            // It was silently showing old cached data as if it were saved/synced,
            // which let real data loss (2-3 days of entries) go unnoticed. All
            // reads now go to the server; this is a plain in-memory-cache
            // Firestore instance (default behavior, no offline persistence).
            // experimentalAutoDetectLongPolling: some networks/ISPs run proxies
            // that silently buffer the live WebChannel connection Firestore uses
            // by default -- the write looks "sent" from the browser's side but
            // the server's confirmation never arrives, so it hangs forever with
            // no error. This tells the SDK to detect that situation and fall
            // back to plain long-polling instead, which those proxies handle
            // correctly. See: https://firebase.google.com/docs/reference/js/firestore_.firestoresettings
            db = initializeFirestore(app, {
                experimentalAutoDetectLongPolling: true
            });

            // Expose for module-level functions (e.g. saveGoal)
            window._db = db;
            window._auth = auth;
            window._doc = doc;
            window._setDoc = setDoc;

            googleProvider = new GoogleAuthProvider();
            console.log("Firebase initialized successfully.");
        } catch (error) {
            console.error("CRITICAL ERROR initializing Firebase:", error);
            console.error("Firebase Config Used:", firebaseConfig);
             const authSection = document.getElementById('auth-section');
             if(authSection) authSection.innerHTML = `<p class="text-red-500 font-bold text-center">Error: Could not initialize Firebase. Please check the console.</p>`;
             throw new Error("Firebase initialization failed.");
        }
        // --- End Firebase Configuration ---
		
		// --- Quiz Settings Defaults ---
			let quizSettings = {
				timePerQuestion: 30, // seconds
				negativeMark: 0.25,
				showAnswersInstantly: true,
				shuffleQuestions: true
			};
			// Load from LocalStorage if exists
			if(localStorage.getItem('cc_quiz_settings')) {
				try {
					quizSettings = { ...quizSettings, ...JSON.parse(localStorage.getItem('cc_quiz_settings')) };
					if (quizSettings.shuffleQuestions === undefined) {
						quizSettings.shuffleQuestions = true;
					}
				} catch (e) {
					console.warn("Could not parse saved quiz settings:", e);
				}
			}
			window.addEventListener('classcaddy:exam-settings-change', (event) => {
				const next = event.detail?.legacy;
				if (next && typeof next === 'object') quizSettings = { ...quizSettings, ...next };
			});


        // --- DOM Elements ---
        const authSection = document.getElementById('auth-section');
        const loginPrompt = document.getElementById('login-prompt');
        const userInfo = document.getElementById('user-info');
        const userDisplay = document.getElementById('user-display');
        const userEmailDisplay = document.getElementById('user-email-display');
        const userIdDisplay = document.getElementById('user-id-display');
		const userPhotoDisplay = document.getElementById('user-photo-display');
        const googleLoginBtn = document.getElementById('google-login-btn');
		const guestLoginBtn = document.getElementById('guest-login-btn');
        const logoutBtn = document.getElementById('logout-btn'); // Main logout button
        const studyPlanContent = document.getElementById('study-plan-content');
        const addMonthBtn = document.getElementById('add-month-btn');
        const monthNavButtonsContainer = document.getElementById('month-nav-buttons');
        const currentMonthPlanDisplay = document.getElementById('current-month-plan-display');
        const noPlansMessage = document.getElementById('no-plans-message');
        const selectMonthMessage = document.getElementById('select-month-message');
        const syncStatusText = document.getElementById('sync-status-text');
		const showAllVocabBtn = document.getElementById('show-all-vocab-btn');

        const authContainerDesktop = document.getElementById('auth-container-desktop');
        const authContainerMobile = document.getElementById('auth-container-mobile');
		let activeWeeksDataCache = {};
		window._weeksCache = activeWeeksDataCache;
        const LAST_ACTIVE_STUDY_DAY_KEY = 'cc_study_plan_last_active_day_v1';
        let restoreLastStudyDayOnOpen = true;

        function getLastActiveStudyDay() {
            try {
                const value = JSON.parse(localStorage.getItem(LAST_ACTIVE_STUDY_DAY_KEY) || 'null');
                if (value && typeof value.monthId === 'string' && typeof value.weekId === 'string' && Number.isInteger(value.dayIndex)) return value;
            } catch (_) {}
            return null;
        }

        function rememberActiveStudyDay(monthId, weekId, dayIndex) {
            if (!monthId || !weekId || !Number.isInteger(dayIndex)) return;
            try { localStorage.setItem(LAST_ACTIVE_STUDY_DAY_KEY, JSON.stringify({ monthId, weekId, dayIndex, updatedAt: Date.now() })); } catch (_) {}
        }

        function restoreLastActiveStudyDay(monthId) {
            if (!restoreLastStudyDayOnOpen) return false;
            const lastDay = getLastActiveStudyDay();
            if (!lastDay || lastDay.monthId !== monthId) return false;
            const daySection = document.getElementById(`day-${lastDay.monthId}-${lastDay.weekId}-${lastDay.dayIndex}`);
            // The activate message can arrive while this month is still loading.
            // Keep the request pending so the first rendered snapshot can retry.
            if (!daySection) return false;
            const monthElement = daySection.closest('.card[data-month-id]');
            monthElement?.querySelectorAll('.day-section:not(.is-collapsed)').forEach(day => day.classList.add('is-collapsed'));
            daySection.classList.remove('is-collapsed');
            restoreLastStudyDayOnOpen = false;
            window.setTimeout(() => {
                const top = daySection.getBoundingClientRect().top + window.scrollY - Math.max(24, window.innerHeight * 0.3);
                window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
            }, 180);
            return true;
        }

        // Header navigation elements
        const pageHeader = document.querySelector('header.main-website-ui');
        const academicDropdown = document.getElementById('academic-dropdown');
        const academicMenu = document.getElementById('academic-menu');
        const academicButton = document.getElementById('academic-button');
        const mobileMenuButton = document.getElementById('mobile-menu-button');
        const mobileMenu = document.getElementById('mobile-menu');
        const mobileAcademicButton = document.getElementById('mobile-academic-button');
        const mobileAcademicMenu = document.getElementById('mobile-academic-menu');

        // Modals
        const storyModal = document.getElementById('story-modal');
        const editStoryModal = document.getElementById('edit-story-modal');
        const saveStoryBtn = document.getElementById('save-story-btn');
        const confirmModal = document.getElementById('confirm-modal');
        const confirmModalTitle = document.getElementById('confirm-modal-title');
        const confirmModalMessage = document.getElementById('confirm-modal-message');
        const confirmModalConfirmBtn = document.getElementById('confirm-modal-confirm');
        const confirmModalCancelBtn = document.getElementById('confirm-modal-cancel');
		const addMonthModal = document.getElementById('add-month-modal');
        const newMonthSelect = document.getElementById('new-month-select');
        const newMonthYear = document.getElementById('new-month-year');
        const saveNewMonthBtn = document.getElementById('save-new-month-btn');
		// --- START: ADD THESE QUIZ ELEMENTS ---
        const quizModal = document.getElementById('quiz-modal');
		const banglaRegex = /[\u0980-\u09FF]/; // Bengali Unicode Range
        const quizStartScreen = document.getElementById('quiz-start-screen');
        const quizStartMessage = document.getElementById('quiz-start-message');
        let quizStartBtn = document.getElementById('quiz-start-btn');
		const quizTitle = document.getElementById('quiz-title');
        const quizMainScreen = document.getElementById('quiz-main-screen');
        const quizQuestionArea = document.getElementById('quiz-question-area'); // <-- ADD THIS
        
        // --- MODIFIED: Moved listener to the new wrapper ---
        quizQuestionArea.addEventListener('animationend', () => {
            quizQuestionArea.classList.remove('slide-in-right', 'slide-in-left');
        });
        // --- END MODIFIED ---
        const quizQuestionNumber = document.getElementById('quiz-question-number');
        const quizScoreEl = document.getElementById('quiz-score');
        const quizQuestionText = document.getElementById('quiz-question-text');
        const quizOptionsContainer = document.getElementById('quiz-options-container');
        const quizNextBtn = document.getElementById('quiz-next-btn');
		const quizPrevBtn = document.getElementById('quiz-prev-btn');
        const quizSkipBtn = document.getElementById('quiz-skip-btn');
        const quizResultsScreen = document.getElementById('quiz-results-screen');
        const quizFinalScore = document.getElementById('summary-final-score');
		const quizPercentage = document.getElementById('summary-percentage'); // <-- MODIFIED
        const quizRestartBtn = document.getElementById('quiz-restart-btn');
		const quizSkippedPromptScreen = document.getElementById('quiz-skipped-prompt-screen');
        const skippedPromptSubmitBtn = document.getElementById('skipped-prompt-submit-btn');
        const skippedPromptAnswerBtn = document.getElementById('skipped-prompt-answer-btn');
        
        let isCatchingUpSkipped = false;
        let skippedQueue = [];
        let skippedQueueIndex = 0;
		// --- START: ADD THESE NEW ELEMENTS ---
        const quizReviewBtn = document.getElementById('quiz-review-btn');
        // --- NEW: Test Weakness Button Listener ---
        const quizTestWeaknessBtn = document.getElementById('quiz-test-weakness-btn');
        if (quizTestWeaknessBtn) {
            quizTestWeaknessBtn.addEventListener('click', () => {
                // 1. Filter to keep only Wrong/Skipped questions
                const weakQuestions = currentQuizQuestions.filter(q => q.isCorrect !== true);
                
                if (weakQuestions.length === 0) {
                    showCustomAlert("No weak points to test!", "success");
                    return;
                }

                // 2. Set them as the new quiz questions
                currentSerialQuestions = weakQuestions.map(q => cloneQuizQuestionWithProcessedOptions(q));
                currentQuizQuestions = (quizSettings.shuffleQuestions !== false)
                    ? shuffleArray(currentSerialQuestions.map(q => ({ ...q })))
                    : currentSerialQuestions.map(q => ({ ...q }));
                
                // 3. Set the flag
                isWeaknessTest = true;

                // 4. Start the game (RunQuizGame will handle hiding the review screen)
                runQuizGame();
            });
        }
        const quizReviewScreen = document.getElementById('quiz-review-screen');
        const quizReviewContent = document.getElementById('quiz-review-content');
        const quizBackToResultsBtn = document.getElementById('quiz-back-to-results-btn');
        // --- END: ADD THESE NEW ELEMENTS ---
		const saveBtn = document.getElementById('quiz-save-btn'); // <-- ADD THIS LINE
		
		
		// --- QUIZ SETTINGS EDIT LOGIC ---
    const quizEditBtn = document.getElementById('quiz-settings-edit-btn');
    const quizSaveBtn = document.getElementById('quiz-settings-save-btn');
    const quizSettingsForm = document.getElementById('quiz-settings-form');
    const quizSettingsDisplay = document.getElementById('quiz-settings-display');
    const settingTimeInput = document.getElementById('setting-time-input');
    const settingNegInput = document.getElementById('setting-neg-input');
    const settingShowAnswers = document.getElementById('setting-show-answers');
    const settingShuffleQuestions = document.getElementById('setting-shuffle-questions');
    const displayToggleShuffle = document.getElementById('display-toggle-shuffle');
    const displayShuffleBadge = document.getElementById('display-shuffle-mode-badge');

    function updateShuffleQuestionsUI(isShuffled) {
        if (settingShuffleQuestions) settingShuffleQuestions.checked = isShuffled;
        if (displayToggleShuffle) displayToggleShuffle.checked = isShuffled;
        if (displayShuffleBadge) {
            if (isShuffled) {
                displayShuffleBadge.textContent = 'ON';
                displayShuffleBadge.className = 'text-[10px] font-bold px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700';
            } else {
                displayShuffleBadge.textContent = 'OFF (Serial)';
                displayShuffleBadge.className = 'text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800';
            }
        }
    }

    function setShuffleQuestionsState(enabled) {
        quizSettings.shuffleQuestions = enabled;
        try {
            localStorage.setItem('cc_quiz_settings', JSON.stringify(quizSettings));
        } catch (e) {
            console.warn('Could not save quiz settings:', e);
        }
        updateShuffleQuestionsUI(enabled);

        // If questions are loaded, reorder them live so Start Quiz uses the selected mode
        if (currentSerialQuestions && currentSerialQuestions.length > 0 && !isWeaknessTest) {
            const freshList = currentSerialQuestions.map(q => cloneQuizQuestionWithProcessedOptions(q));
            currentQuizQuestions = enabled ? shuffleArray(freshList) : freshList;
        }
    }

    if (displayToggleShuffle) {
        displayToggleShuffle.addEventListener('change', (e) => {
            setShuffleQuestionsState(e.target.checked);
        });
    }

    if (settingShuffleQuestions) {
        settingShuffleQuestions.addEventListener('change', (e) => {
            setShuffleQuestionsState(e.target.checked);
        });
    }

    if (quizEditBtn) {
        // Init Inputs with current values
        settingTimeInput.value = quizSettings.timePerQuestion;
        settingNegInput.value = quizSettings.negativeMark;
        if(settingShowAnswers) settingShowAnswers.checked = quizSettings.showAnswersInstantly;
        updateShuffleQuestionsUI(quizSettings.shuffleQuestions !== false);

        quizEditBtn.addEventListener('click', () => {
            const isHidden = quizSettingsForm.classList.contains('hidden');
            if (isHidden) {
                quizSettingsForm.classList.remove('hidden');
                quizSettingsDisplay.classList.add('opacity-50'); // Dim display
                if (settingShuffleQuestions) {
                    settingShuffleQuestions.checked = quizSettings.shuffleQuestions !== false;
                }
            } else {
                quizSettingsForm.classList.add('hidden');
                quizSettingsDisplay.classList.remove('opacity-50');
            }
        });

        quizSaveBtn.addEventListener('click', () => {
            const newTime = parseInt(settingTimeInput.value) || 30;
            const newNeg = parseFloat(settingNegInput.value) || 0;
            const newShuffle = settingShuffleQuestions ? settingShuffleQuestions.checked : true;

            quizSettings.timePerQuestion = newTime;
            quizSettings.negativeMark = newNeg;
            if(settingShowAnswers) quizSettings.showAnswersInstantly = settingShowAnswers.checked;
            setShuffleQuestionsState(newShuffle);

            // Save to Storage
            localStorage.setItem('cc_quiz_settings', JSON.stringify(quizSettings));

            // Update UI
            updateQuizStartScreenUI();
            
            // Close Form
            quizSettingsForm.classList.add('hidden');
            quizSettingsDisplay.classList.remove('opacity-50');
        });
    }

    // Function to update the Start Screen Text
    function updateQuizStartScreenUI() {
        const displayNeg = document.getElementById('display-neg-mark');
        const displayTimeQ = document.getElementById('display-time-per-q');
        const displayTotal = document.getElementById('display-total-time');
        
        // Ensure shuffle UI is in sync
        updateShuffleQuestionsUI(quizSettings.shuffleQuestions !== false);

        // Calculate total time based on currently loaded (or pending) questions
        const qCount = (typeof window._pendingQuizQuestionCount === 'number')
            ? window._pendingQuizQuestionCount
            : (currentQuizQuestions ? currentQuizQuestions.length : 0);

        const secondsPerQuestion = quizSettings.timePerQuestion;

        const totalSeconds = qCount * secondsPerQuestion;
        
        // Format Time (MM:SS)
        const m = Math.floor(totalSeconds / 60).toString().padStart(2, '0');
        const s = (totalSeconds % 60).toString().padStart(2, '0');

        if(displayNeg) displayNeg.textContent = quizSettings.negativeMark;
        if(displayTimeQ) displayTimeQ.textContent = secondsPerQuestion + 's';
        if(displayTotal) displayTotal.textContent = `${m}:${s}`;
    }
	
        
        let progressChart = null; // Holds the chart instance
        let studyTimeDailyChart = null;
        let studyTimeSubjectChart = null;
        let studyTimeStackedChart = null;

        function getChartThemeColors() {
            const isDark = document.body.classList.contains('dark-mode') || document.documentElement.classList.contains('dark');
            return {
                isDark,
                tick: isDark ? '#cbd5e1' : '#4b5563',
                grid: isDark ? 'rgba(148, 163, 184, 0.16)' : 'rgba(15, 23, 42, 0.08)',
                legend: isDark ? '#e2e8f0' : '#374151',
                pointBg: isDark ? '#0f172a' : '#ffffff'
            };
        }

        function updateChartInstanceTheme(chart) {
            if (!chart || !chart.options) return;
            const theme = getChartThemeColors();
            if (chart.options.scales) {
                Object.values(chart.options.scales).forEach(scale => {
                    if (!scale) return;
                    scale.ticks = { ...(scale.ticks || {}), color: theme.tick };
                    scale.grid = { ...(scale.grid || {}), color: theme.grid };
                    if (scale.title) {
                        scale.title = { ...scale.title, color: theme.tick };
                    }
                });
            }
            if (chart.options.plugins?.legend?.labels) {
                chart.options.plugins.legend.labels.color = theme.legend;
            }
            chart.update('none');
        }

        function updateAllChartsTheme() {
            [progressChart, studyTimeDailyChart, studyTimeSubjectChart, studyTimeStackedChart].forEach(updateChartInstanceTheme);
        }

        function getSelfHostedPrintFontsCss() {
            const origin = (typeof window !== 'undefined' && window.location && window.location.origin) ? window.location.origin : '';
            return `
                @font-face {
                    font-family: 'Inter';
                    font-weight: 100 900;
                    font-style: normal;
                    font-display: swap;
                    src: url('${origin}/fonts/font_1.woff2') format('woff2');
                    unicode-range: U+0000-024F, U+1E00-1EFF, U+2000-206F, U+FB00-FB06;
                }
                @font-face {
                    font-family: 'Kalpurush';
                    font-weight: 100 900;
                    font-style: normal;
                    font-display: swap;
                    src: url('${origin}/fonts/font_2.woff2') format('woff2');
                    unicode-range: U+0980-09FF, U+0964-0965, U+200C-200D, U+25CC;
                }
                .katex .mtext, .katex .mord.text {
                    font-family: 'Kalpurush', KaTeX_Main, 'Times New Roman', serif !important;
                }
            `;
        }

        function getPrintRichHeadHtml() {
            const katexCssUrls = [];
            try {
                document.querySelectorAll('link[rel="stylesheet"]').forEach(link => {
                    if (link.href && /katex/i.test(link.href)) {
                        katexCssUrls.push(`<link rel="stylesheet" href="${link.href}">`);
                    }
                });
            } catch {
                // Ignore stylesheet inspection errors
            }
            if (katexCssUrls.length === 0) {
                katexCssUrls.push('<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.16.21/dist/katex.min.css">');
            }
            return `
                ${katexCssUrls.join('\n')}
                <style>
                    ${getSelfHostedPrintFontsCss()}
                    body, .cc-rich-content { font-family: 'Inter', 'Kalpurush', sans-serif; }
                    .cc-rich-content { line-height: 1.55; overflow-wrap: anywhere; word-break: break-word; }
                    .cc-rich-content.cc-rich-inline { display: inline; }
                    .cc-rich-content p { margin: 0.25em 0; }
                    .cc-rich-content p:first-child { margin-top: 0; }
                    .cc-rich-content p:last-child { margin-bottom: 0; }
                    .cc-rich-content img { max-width: 100%; height: auto; border-radius: 4px; margin: 4px 0; }
                    .cc-code-block { position: relative; margin: 5px 0; border: 1px solid #cbd5e1; border-radius: 5px; background: #f8fafc; overflow: hidden; }
                    .cc-code-lang { position: absolute; top: 3px; right: 6px; font-size: 9px; font-weight: 700; text-transform: uppercase; color: #475569; }
                    .cc-code-block pre { margin: 0; padding: 8px 10px; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, 'Kalpurush', monospace; font-size: 10px; white-space: pre-wrap; word-break: break-word; color: #0f172a; }
                    .cc-inline-code, .cc-rich-content code:not(.hljs) { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, 'Kalpurush', monospace; font-size: 0.9em; padding: 1px 4px; background: #f1f5f9; border: 1px solid #cbd5e1; border-radius: 3px; }
                    .cc-table-scroll { width: 100%; overflow-x: auto; margin: 4px 0; }
                    .cc-table-scroll table { width: 100%; border-collapse: collapse; font-size: 10px; }
                    .cc-table-scroll th, .cc-table-scroll td { border: 1px solid #cbd5e1; padding: 4px 6px; text-align: left; }
                    .hljs-comment, .hljs-quote { color: #64748b; font-style: italic; }
                    .hljs-keyword, .hljs-selector-tag { color: #7c3aed; font-weight: 600; }
                    .hljs-number, .hljs-literal, .hljs-variable { color: #0369a1; }
                    .hljs-string, .hljs-doctag { color: #047857; }
                    .hljs-title, .hljs-section { color: #b91c1c; font-weight: 600; }
                </style>
            `;
        }
		let currentQuizResultData = null; // <-- ADD THIS
		let savedResultsCache = null; // <-- ADD THIS, for caching results
		let isQuizResultSaved = false;
        let currentUser = null;
        let userId = null;
        let unsubscribePlans = null; // For the list of month buttons
        let unsubscribeActiveMonth = null; // For the currently displayed month
        let currentStoryTarget = null;
        let currentConfirmAction = null;
        let currentVocabCodeTarget = null;
		let isCheckboxClickGlobal = null;
		let currentMcqTarget = null;
		let autosaveTimer = null;
		let isWeaknessTest = false; // <--- ADD THIS
		// --- START: GUEST MODE VARS ---
        const MEHEDI_UID = "0RngZmzJioaZB4XiKKvGB7lKlxv1"; // <-- PASTE YOUR UID
        let isGuestMode = false;
        // --- END: GUEST MODE VARS ---
		
		// --- START: ADD THESE QUIZ STATE VARIABLES ---
        let currentVocabData = []; // Renamed from currentQuizData
        let currentMcqData = []; // NEW variable for MCQ quizzes
		let currentOptionPool = null;
        let currentQuizQuestions = [];
        let currentSerialQuestions = []; // Stores questions in pristine serial (sequential) order
        let currentQuizQuestionIndex = 0;
        let currentQuizScore = 0;
		let quizTimerInterval = null;
		let quizTotalSeconds = 0; // <-- এই লাইনটি যোগ করুন
        let quizRemainingSeconds = 0; // <-- এই লাইনটি যোগ করুন
		let quizStartTime = 0;
        // --- END: QUIZ STATE VARIABLES ---
		let isReviewingSavedResult = false; // <--- ADD THIS to track where we came from
		// --- START: ADD THESE ---
        let currentMonthDeleteTarget = null; // Stores {monthId, monthName}
        const deleteMonthConfirmModal = document.getElementById('delete-month-confirm-modal');
        const deleteMonthTitle = document.getElementById('delete-month-title');
        const deleteMonthChallengeText = document.getElementById('delete-month-challenge-text');
        const deleteMonthInput = document.getElementById('delete-month-input');
        const deleteMonthError = document.getElementById('delete-month-error');
        const deleteMonthCancelBtn = document.getElementById('delete-month-cancel-btn');
        const deleteMonthConfirmBtn = document.getElementById('delete-month-confirm-btn');
		// --- START: ADD THIS LISTENER ---
        // অ্যানিমেশন শেষ হলে 'modal-shake' ক্লাসটি স্বয়ংক্রিয়ভাবে রিমুভ করুন
        deleteMonthConfirmModal.querySelector('.modal-content').addEventListener('animationend', function() {
            this.classList.remove('modal-shake');
        });
        // --- END: ADD THIS LISTENER ---
        

        // --- Header Navigation & Scroll Logic (batched reads/writes + rAF throttled) ---
        let lastAppliedStickyHeaderHeight = -1;
        function updateStickyOffsets(effectiveHeaderHeight) {
            lastAppliedStickyHeaderHeight = effectiveHeaderHeight;
            const headerTopPx = `${effectiveHeaderHeight}px`;
            const pendingWrites = [];

            // Phase 1: Batch ALL DOM reads first (zero interleaved style writes)
            document.querySelectorAll('.sticky-progress-wrapper').forEach(bar => {
                pendingWrites.push([bar, headerTopPx]);
            });

            document.querySelectorAll('.week-section').forEach(weekSection => {
                const weeklyBar = weekSection.querySelector('.sticky-progress-wrapper');
                const weeklyBarHeight = weeklyBar ? weeklyBar.offsetHeight : 0;
                const dayHeaderTop = effectiveHeaderHeight + weeklyBarHeight;
                const dayHeaderTopPx = `${dayHeaderTop}px`;

                weekSection.querySelectorAll('.day-section-header.sticky-day-row').forEach(dayHeader => {
                    pendingWrites.push([dayHeader, dayHeaderTopPx]);
                    const daySection = dayHeader.closest('.day-section');
                    const timerRow = daySection ? daySection.querySelector('.day-timer-row.sticky-day-row') : null;
                    if (timerRow) {
                        pendingWrites.push([timerRow, `${dayHeaderTop + dayHeader.offsetHeight}px`]);
                    }
                });
            });

            // Phase 2: Batch ALL DOM writes together (only when value actually changed)
            for (let i = 0; i < pendingWrites.length; i++) {
                const [el, topVal] = pendingWrites[i];
                if (el.style.top !== topVal) {
                    el.style.top = topVal;
                }
            }
        }
        window.updateStickyOffsets = updateStickyOffsets;

        if (pageHeader) {
            let lastScrollY = window.scrollY;
            let cachedHeaderHeight = pageHeader.offsetHeight || 65;
            let stickyScrollRaf = null;

            const recalcSticky = () => {
                cachedHeaderHeight = pageHeader.offsetHeight || 65;
                const isHeaderHidden = pageHeader.classList.contains('header-hidden');
                const effectiveHeaderHeight = isHeaderHidden ? 0 : cachedHeaderHeight;
                updateStickyOffsets(effectiveHeaderHeight);
            };
            window.recalcSticky = recalcSticky;
            window.addEventListener('resize', () => {
                cachedHeaderHeight = pageHeader.offsetHeight || 65;
                recalcSticky();
            }, { passive: true });
            // Initial calculation after render
            setTimeout(recalcSticky, 0);

            window.addEventListener('scroll', () => {
                if (stickyScrollRaf) return;
                stickyScrollRaf = requestAnimationFrame(() => {
                    stickyScrollRaf = null;
                    const currentScrollY = window.scrollY;
                    let isHeaderHidden = pageHeader.classList.contains('header-hidden');

                    if (currentScrollY > lastScrollY && currentScrollY > 100) {
                        if (!isHeaderHidden) {
                            pageHeader.classList.add('header-hidden');
                            isHeaderHidden = true;
                        }
                    } else if (currentScrollY < lastScrollY || currentScrollY <= 0) {
                        if (isHeaderHidden) {
                            pageHeader.classList.remove('header-hidden');
                            isHeaderHidden = false;
                        }
                    }

                    lastScrollY = currentScrollY <= 0 ? 0 : currentScrollY;
                    const effectiveHeaderHeight = isHeaderHidden ? 0 : cachedHeaderHeight;
                    if (effectiveHeaderHeight !== lastAppliedStickyHeaderHeight) {
                        updateStickyOffsets(effectiveHeaderHeight);
                    }
                });
            }, { passive: true });
        }

        if (academicDropdown && academicMenu && academicButton) {
            let hideTimeout;
            const showMenu = () => { clearTimeout(hideTimeout); academicMenu.classList.remove('hidden'); };
            const hideMenu = () => { academicMenu.classList.add('hidden'); };
            const hideMenuWithDelay = () => { hideTimeout = setTimeout(hideMenu, 2000); };

            academicButton.addEventListener('click', (event) => {
                event.stopPropagation();
                academicMenu.classList.toggle('hidden');
            });
            academicDropdown.addEventListener('mouseenter', showMenu);
            academicDropdown.addEventListener('mouseleave', hideMenuWithDelay);
            window.addEventListener('click', (event) => {
                if (!academicDropdown.contains(event.target)) {
                    hideMenu();
                }
            });
        }

        if (mobileMenuButton && mobileMenu) {
            mobileMenuButton.addEventListener('click', () => {
                mobileMenu.classList.toggle('hidden');
            });
        }

        if (mobileAcademicButton && mobileAcademicMenu) {
            mobileAcademicButton.addEventListener('click', () => {
                mobileAcademicMenu.classList.toggle('hidden');
                const arrowIcon = mobileAcademicButton.querySelector('svg');
                if (arrowIcon) {
                    arrowIcon.classList.toggle('rotate-180');
                }
            });
        }
        // --- End Header Logic ---



		// --- START: ADD REDIRECT HANDLER ---
        // This runs on page load to "catch" a redirect login
        getRedirectResult(auth)
            .then((result) => {
                if (result) {
                    // Successfully signed in from a redirect.
                    // onAuthStateChanged will now fire with this user.
                    console.log("Login successful (from redirect):", result.user);
                }
            }).catch((error) => {
                console.error("Google Redirect Sign-In Error:", error);
            });
        // --- END: ADD REDIRECT HANDLER ---
		
        // --- Authentication ---
        function updateAuthUI(user) {
             // --- START: TARGET HEADER LOGO ---
             const headerLogo = document.querySelector('img[alt="DU Logo"]');
             const headerLink = headerLogo ? headerLogo.closest('a') : null;
             // --- END: TARGET HEADER LOGO ---

             if (user) {
				 
				initSettingsSync(user.uid);
                // --- START: GUEST MODE LOGIC ---
                if (user.isAnonymous && user.uid === MEHEDI_UID) {
                    isGuestMode = true;
                } else {
                    isGuestMode = false; // Reset for real users
                }
                // --- END: GUEST MODE LOGIC ---

                currentUser = user;
                userId = user.uid; // This will be MEHEDI_UID in guest mode
                window._currentUserId = userId;
                window.dispatchEvent(new Event('classcaddy:exam-auth-ready'));
                console.log("User logged in:", userId);
                console.log("Is Guest Mode:", isGuestMode); 

                loginPrompt.style.display = 'none';
                userInfo.classList.remove('hidden');
                userDisplay.textContent = user.displayName || 'User';
                userEmailDisplay.textContent = user.email || (user.isAnonymous ? 'Guest (Read-Only)' : ''); 
                userIdDisplay.textContent = `ID: ${userId}`;
				
                // Update the card profile pic (existing code)
                if (user.photoURL) {
                    userPhotoDisplay.src = user.photoURL;
                    userPhotoDisplay.classList.remove('hidden');
                } else {
                    userPhotoDisplay.classList.add('hidden');
                }
                if (headerLogo) {
                    headerLogo.src = user.photoURL || 'images/logo.png';
                    if (headerLink) headerLink.removeAttribute('href');
                }
                userIdDisplay.title = 'Your unique User ID';

                // ... (Rest of your existing Login logic for buttons/headers) ...
                if (isGuestMode) {
                    logoutBtn.innerHTML = '<i class="fas fa-sign-out-alt mr-1"></i> Exit Guest Mode'; 
                } else {
                    logoutBtn.innerHTML = 'Log Out'; 
                }
                logoutBtn.classList.remove('hidden');

                // --- START: REMOVE LOGOUT BUTTON FROM HEADER ---
                const profileDisplayName = user.displayName || user.email?.split('@')[0] || 'User';
                const escapedName = String(isGuestMode ? 'Guest Mode' : profileDisplayName).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
                let loggedInHTML = '';
                if (isGuestMode) {
                    // Removed the 'Exit' button from here
                    loggedInHTML = `<button type="button" data-open-classcaddy-settings class="rounded-full px-3 py-2 text-sm font-semibold text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800" aria-label="প্রোফাইল ও অ্যাপ সেটিংস খুলুন">${escapedName}</button>`;
                } else {
                    // Removed the 'Log Out' button from here
                    loggedInHTML = `<button type="button" data-open-classcaddy-settings class="rounded-full px-3 py-2 text-sm font-semibold text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800" aria-label="প্রোফাইল ও অ্যাপ সেটিংস খুলুন">${escapedName}</button>`;
                    try {
                        const profileName = user.displayName || user.email?.split('@')[0] || 'User';
                        localStorage.setItem('cc_auth_user', JSON.stringify({
                            uid: user.uid,
                            displayName: profileName,
                            email: user.email || '',
                            photoURL: user.photoURL || null,
                            isLoggedIn: true
                        }));
                        localStorage.setItem('class_caddy_user', JSON.stringify({
                            name: profileName,
                            email: user.email || '',
                            photoURL: user.photoURL || null,
                            isLoggedIn: true
                        }));
                    } catch (e) {}
                }
                
                authContainerDesktop.innerHTML = loggedInHTML;
                
                // Note: If you still want the button on MOBILE menu only, we can add it back here manually. 
                // For now, this removes it from both Desktop Header and Mobile Menu to be consistent.
                const safePhoto = String(user.photoURL || 'images/logo.png').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
                authContainerMobile.innerHTML = `<button type="button" data-open-classcaddy-settings class="flex w-full items-center gap-3 rounded-xl p-2 text-left text-sm font-semibold text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800" aria-label="প্রোফাইল ও অ্যাপ সেটিংস খুলুন"><img src="${safePhoto}" alt="" class="h-10 w-10 rounded-full border border-emerald-300 object-cover"><span>${isGuestMode ? 'Guest Mode' : escapedName}</span></button>`;
                // --- END: REMOVE LOGOUT BUTTON FROM HEADER ---

                // We can safely leave these listeners; the ?. check prevents errors if the buttons don't exist
                document.getElementById('logout-btn-header')?.addEventListener('click', handleLogout);
                document.getElementById('logout-btn-mobile')?.addEventListener('click', handleLogout);

                studyPlanContent.classList.remove('hidden');
                loadStudyPlans();
                // Init streak widget — small delay lets loadStudyPlans() start its
                // onSnapshot chain so the cache has a head-start before polling begins.
                setTimeout(() => {
                    if (typeof initStreakGoalWidget === 'function') initStreakGoalWidget();
                }, 200);
            } else {
                // --- CRITICAL FIX: CLEAR DATA CACHE ON LOGOUT ---
                activeWeeksDataCache = {}; // Wipes the study plan data
                window._weeksCache = activeWeeksDataCache;
                window._allPlanDaysCache = null; // Wipes the universal cross-month streak data
                window._currentMonthId = null;
                savedResultsCache = null;  // Wipes the quiz results data
                // ------------------------------------------------

                // --- START: GUEST MODE LOGIC (LOGOUT) ---
                isGuestMode = false;
                // --- END: GUEST MODE LOGIC ---
                currentUser = null;
                userId = null;
                window._currentUserId = null;
                try {
                    localStorage.removeItem('cc_auth_user');
                    localStorage.removeItem('class_caddy_user');
                } catch (e) {}
                // Clear streak/goal/history data so next account starts fresh
                ['studyStreak_v1', 'studyDailyGoal_v1', 'studyDayHistory_v1'].forEach(base => {
                    Object.keys(localStorage).filter(k => k.startsWith(base)).forEach(k => localStorage.removeItem(k));
                });
                // Reset streak widget to blank state immediately
                if (typeof initStreakGoalWidget === 'function') initStreakGoalWidget();
                console.log("User logged out");

                // --- START: RESET HEADER LOGO TO DU ---
                if (headerLogo) {
                    headerLogo.src = "/images/du_logo.png"; // Revert to DU Logo
                    if (headerLink) headerLink.href = "https://du.ac.bd/"; // Restore DU Link
                }
                // --- END: RESET HEADER LOGO TO DU ---

                loginPrompt.style.display = 'block';
                userInfo.classList.add('hidden');
                logoutBtn.classList.add('hidden');
                
                userPhotoDisplay.classList.add('hidden');
                userPhotoDisplay.src = "";

                // --- START: GOOGLE BRANDED SIGN IN BUTTON ---
                const googleLogo = "data:image/svg+xml;base64,PHN2ZyB2ZXJzaW9uPSIxLjEiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyIgd2lkdGg9IjE4cHgiIGhlaWdodD0iMThweCIgdmlld0JveD0iMCAwIDQ4IDQ4Ij48Zz48cGF0aCBmaWxsPSIjRUE0MzM1IiBkPSJNMjQgOS41YzMuNTQgMCA2LjcxIDEuMjIgOS4yMSAzLjZsNi44NS02Ljg1QzM1LjkgMi4zOCAzMC40NyAwIDI0IDAgMTQuNjIgMCA2LjUxIDUuMzggMi41NiAxMy4yMmw3Ljk4IDYuMTlDMTIuNDMgMTMuNzIgMTcuNzQgOS41IDI0IDkuNXoiPjwvcGF0aD48cGF0aCBmaWxsPSIjNDI4NUY0IiBkPSJNNDYuOTggMjQuNTVjMC0xLjU3LS4xNS0zLjA5LS4zOC00LjU1SDI0djkuMDJoMTIuOTRjLS41OCAyLjk2LTIuMjYgNS40OC00Ljc4IDcuMThsNy43MyA2YzQuNTEtNC4xOCA3LjA5LTEwLjM2IDcuMDktMTcuNjV6Ij48L3BhdGg+PHBhdGggZmlsbD0iI0ZCQkMwNSIgZD0iTTEwLjUzIDI4LjU5Yy0uNDgtMS40NS0uNzYtMi45OS0uNzYtNC41OXMuMjctMy4xNC43Ni00LjU5bC03Ljk4LTYuMTlDMS4yNSAxNi4xMyAwIDIwLjA4IDAgMjRjMCAzLjkyIDEuMjUgNy44NyAyLjk5IDEwLjk4bDcuNTQtNS45OXoiPjwvcGF0aD48cGF0aCBmaWxsPSIjMzRBMDMyIiBkPSJNMjQgNDhjNi40OCAwIDExLjkzLTIuMTMgMTUuODktNS44MWwtNy43My02Yy0yLjE1IDEuNDUtNC45MiAyLjMtOC4xNiAyLjMtNi4yNiAwLTExLjU3LTQuMjItMTMuNDctOS45MWwtNy45OCA2LjE5QzYuNTEgNDIuNjIgMTQuNjIgNDggMjQgNDh6Ij48L3BhdGg+PHBhdGggZmlsbD0ibm9uZSIgZD0iTTAgMGg0OHY0OEgweiI+PC9wYXRoPjwvZz48L3N2Zz4=";

                const loggedOutHTML = `
                    <button id="header-signin-btn" class="flex items-center gap-3 px-4 py-2 bg-white hover:bg-gray-50 text-gray-700 border border-gray-300 rounded-full transition-colors text-sm font-medium shadow-sm">
                        <img src="${googleLogo}" alt="G" class="w-5 h-5">
                        <span>Sign in</span>
                    </button>`;
                
                // For mobile, we adjust formatting to center it
                const mobileLoggedOutHTML = loggedOutHTML
                    .replace('id="header-signin-btn"', 'id="mobile-signin-btn"')
                    .replace('flex items-center', 'flex items-center justify-center w-full');

                authContainerDesktop.innerHTML = loggedOutHTML;
                authContainerMobile.innerHTML = mobileLoggedOutHTML;

                function showUnauthorizedDomainModal() {
                    const domain = window.location.hostname;
                    let modal = document.getElementById('cc-unauth-domain-modal');
                    if (!modal) {
                        modal = document.createElement('div');
                        modal.id = 'cc-unauth-domain-modal';
                        modal.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(15,23,42,0.75);display:flex;align-items:center;justify-content:center;padding:16px;font-family:Inter,sans-serif;';
                        document.body.appendChild(modal);
                    }
                    modal.innerHTML = `
                        <div style="background:#ffffff;color:#1f2937;max-width:480px;width:100%;border-radius:12px;padding:20px 22px;box-shadow:0 20px 25px -5px rgba(0,0,0,0.2);border:1px solid #e5e7eb;">
                            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
                                <h3 style="margin:0;font-size:1.05rem;font-weight:700;color:#b91c1c;">Authorize Domain for Google Sign-In</h3>
                                <button id="cc-unauth-close-btn" style="background:none;border:none;font-size:1.25rem;cursor:pointer;color:#6b7280;">&times;</button>
                            </div>
                            <p style="font-size:0.85rem;color:#4b5563;line-height:1.5;margin:0 0 12px;">
                                This preview domain is not yet allowlisted in Firebase project <strong>study-plan17</strong>. Add the domain below in <strong>Firebase Console &rarr; Authentication &rarr; Settings &rarr; Authorized domains</strong>:
                            </p>
                            <div style="display:flex;align-items:center;gap:8px;background:#f3f4f6;border:1px solid #d1d5db;border-radius:8px;padding:8px 10px;margin-bottom:14px;">
                                <code style="font-size:0.78rem;color:#111827;word-break:break-all;flex:1;">${domain}</code>
                                <button id="cc-unauth-copy-btn" style="background:#10b981;color:#fff;border:none;border-radius:6px;padding:5px 10px;font-size:0.75rem;font-weight:600;cursor:pointer;white-space:nowrap;">Copy Domain</button>
                            </div>
                            <div style="display:flex;justify-content:flex-end;gap:8px;">
                                <a href="https://console.firebase.google.com/project/study-plan17/authentication/settings" target="_blank" rel="noopener noreferrer" style="background:#2563eb;color:#fff;text-decoration:none;border-radius:6px;padding:7px 12px;font-size:0.8rem;font-weight:600;">Open Firebase Console</a>
                                <button id="cc-unauth-ok-btn" style="background:#e5e7eb;color:#374151;border:none;border-radius:6px;padding:7px 14px;font-size:0.8rem;font-weight:600;cursor:pointer;">Close</button>
                            </div>
                        </div>
                    `;
                    modal.style.display = 'flex';
                    const closeModal = () => { modal.style.display = 'none'; };
                    modal.querySelector('#cc-unauth-close-btn')?.addEventListener('click', closeModal);
                    modal.querySelector('#cc-unauth-ok-btn')?.addEventListener('click', closeModal);
                    modal.querySelector('#cc-unauth-copy-btn')?.addEventListener('click', (ev) => {
                        navigator.clipboard?.writeText(domain);
                        ev.target.textContent = 'Copied!';
                    });
                }

                // Define the login trigger
                const triggerHeaderLogin = async () => {
                    try {
                        await signInWithPopup(auth, googleProvider);
                    } catch (error) {
                        if (error && error.code === 'auth/unauthorized-domain') {
                            showUnauthorizedDomainModal();
                            return;
                        }
                        console.warn("Header Sign-In Notice:", error);
                        showCustomAlert(`Sign-in error: ${error.code}`, "error");
                    }
                };

                // Attach listeners to the new buttons
                document.getElementById('header-signin-btn')?.addEventListener('click', triggerHeaderLogin);
                document.getElementById('mobile-signin-btn')?.addEventListener('click', triggerHeaderLogin);
                // --- END: GOOGLE BRANDED SIGN IN BUTTON ---
                studyPlanContent.classList.add('hidden');
                monthNavButtonsContainer.innerHTML = '';
                currentMonthPlanDisplay.innerHTML = '';
                noPlansMessage.style.display = 'block';
                 selectMonthMessage.classList.add('hidden');

                if (unsubscribePlans) unsubscribePlans();
                if (unsubscribeActiveMonth) unsubscribeActiveMonth();
                unsubscribePlans = null;
                unsubscribeActiveMonth = null;
            }
        }
		
        onAuthStateChanged(auth, async (user) => {
             console.log("Auth state changed. User:", user);
             if (user) {
                updateAuthUI(user);
             } else {
                 if (auth.currentUser) {
                     updateAuthUI(auth.currentUser);
                     return;
                 }
                 if (typeof __initial_auth_token !== 'undefined' && __initial_auth_token) {
                     try {
                         await signInWithCustomToken(auth, __initial_auth_token);
                    } catch (error) {
                     console.error("Error signing in with custom token:", error);
                     updateAuthUI(null); // Show login prompt
					}
                 } else {
                     // No user and no custom token, show login prompt
                     updateAuthUI(null);
                 }
             }
        });

        googleLoginBtn.addEventListener('click', async () => { 
            try { 
                await signInWithPopup(auth, googleProvider);
            } catch (error) { 
                if (error && error.code === 'auth/unauthorized-domain') {
                    const domain = window.location.hostname;
                    let modal = document.getElementById('cc-unauth-domain-modal');
                    if (modal) {
                        modal.style.display = 'flex';
                    } else {
                        showCustomAlert(`Please add "${domain}" to Firebase Console → Authentication → Settings → Authorized domains in project study-plan17.`, "error");
                    }
                    return;
                }
                console.warn("Google Sign-In Notice:", error); 
                showCustomAlert(`Sign-in error: ${error.code}`, "error");
            } 
        });
		
		guestLoginBtn.addEventListener('click', () => {
            isGuestMode = true;
            // Create a "fake" user object for the guest session
            const guestUser = {
                uid: MEHEDI_UID,
                displayName: "Guest (Viewing Mehedi's Plan)",
                email: "read-only@guest.com",
				photoURL: "images/profile.jpg",
                isAnonymous: true // Use this to check for guest mode
            };
            // Manually call updateAuthUI with this guest user
            updateAuthUI(guestUser);
        });
        async function handleLogout() { 
            try { 
                if (isGuestMode) {
                    // This is a guest, just reload the UI to the logged-out state
                    isGuestMode = false;
                    updateAuthUI(null); // This will reset everything
                } else {
                    // This is a real user, sign them out
                    if (unsubscribeActiveMonth) unsubscribeActiveMonth(); 
                    unsubscribeActiveMonth = null; 
                    await signOut(auth); 
                    console.log("Logout successful.");
                    // onAuthStateChanged will fire and call updateAuthUI(null)
                }
            } catch (error) { 
                console.error("Logout Error:", error); 
            } 
        }
		
        window._classCaddyUpdateProfile = async (name) => {
            if (!auth.currentUser || auth.currentUser.isAnonymous) throw new Error('নাম বদলাতে Google account-এ সাইন ইন করুন।');
            await updateProfile(auth.currentUser, { displayName: name });
            updateAuthUI(auth.currentUser);
        };
        window._classCaddySaveAppSettings = async (settings) => {
            if (!auth.currentUser || auth.currentUser.isAnonymous) return;
            let currentSettings = {};
            try { currentSettings = JSON.parse(localStorage.getItem('class_caddy_settings_v1') || '{}'); } catch (_) {}
            const value = { ...currentSettings, ...(settings || {}) };
            delete value.__classCaddyParentSync;
            if (!['light', 'dark', 'sepia', 'forest', 'midnight'].includes(value.theme)) value.theme = ['light', 'dark', 'sepia', 'forest', 'midnight'].includes(localStorage.getItem('class_caddy_theme')) ? localStorage.getItem('class_caddy_theme') : 'dark';
            if (!['sans-serif', 'amiri', 'hind-siliguri', 'kalpurush'].includes(value.banglaFont)) value.banglaFont = 'sans-serif';
            if (!['small', 'medium', 'large'].includes(value.readingSize)) value.readingSize = 'small';
            if (!['bn', 'en'].includes(value.language)) {
                const savedLanguage = localStorage.getItem('cc_home_lang');
                value.language = savedLanguage === 'bn' || savedLanguage === 'en' ? savedLanguage : 'en';
            }
            const fontSize = value.readingSize === 'small' ? 14 : value.readingSize === 'large' ? 18 : 16;
            await setDoc(doc(db, `artifacts/${appId}/users/${auth.currentUser.uid}/settings`, 'preferences'), {
                appSettings: value, darkMode: ['dark', 'forest', 'midnight'].includes(value.theme), fontSize,
                language: value.language, updatedAt: Timestamp.now()
            }, { merge: true });
        };
        window._classCaddySaveExamPreferences = async (legacy, exam) => {
            if (!auth.currentUser || auth.currentUser.isAnonymous) return;
            await setDoc(doc(db, `artifacts/${appId}/users/${auth.currentUser.uid}/settings`, 'preferences'), {
                quizPreferences: legacy, examPreferences: exam, updatedAt: Timestamp.now()
            }, { merge: true });
        };
        window._classCaddySignOut = handleLogout;
        window.openClassCaddySettings = async () => {
            try {
                const profileUser = auth.currentUser || currentUser;
                const { openSettingsDialog } = await import('./src/lib/settingsModal.ts');
                openSettingsDialog({
                    profile: {
                        name: profileUser?.displayName || profileUser?.email?.split('@')[0] || (isGuestMode ? 'Guest Mode' : 'শিক্ষার্থী'),
                        email: profileUser?.email || '',
                        photoURL: profileUser?.photoURL || 'images/logo.png',
                        uid: profileUser?.uid,
                        isLoggedIn: Boolean(profileUser),
                    },
                    onSaveProfile: async (name) => {
                        await window._classCaddyUpdateProfile(name);
                    },
                    onSaveAppSettings: window._classCaddySaveAppSettings,
                    onSaveExamPreferences: window._classCaddySaveExamPreferences,
                    onExportCloudBackup: async () => auth.currentUser && !auth.currentUser.isAnonymous ? exportFullUserBackup(auth.currentUser.uid) : null,
                    onRestoreCloudBackup: async (data) => {
                        if (!auth.currentUser || auth.currentUser.isAnonymous) throw new Error('Firebase-এর backup restore করতে account-এ sign in করুন।');
                        return restoreFullUserBackup(auth.currentUser.uid, data);
                    },
                    onRestoreProfile: async (name) => { if (auth.currentUser && !auth.currentUser.isAnonymous) await updateProfile(auth.currentUser, { displayName: name }); },
                    onSignOut: handleLogout,
                });
            } catch (error) {
                console.error('Could not open Class Caddy settings:', error);
            }
        };
        document.addEventListener('click', (event) => {
            const target = event.target instanceof Element ? event.target : null;
            if (!target) return;
            if (target.closest('[data-open-classcaddy-settings]')) {
                event.preventDefault();
                window.openClassCaddySettings();
                return;
            }
            if (target.closest('header.main-website-ui img[alt="DU Logo"]') && !target.closest('header.main-website-ui img[alt="DU Logo"]')?.closest('a')?.getAttribute('href')) {
                event.preventDefault();
                window.openClassCaddySettings();
            }
        });

        logoutBtn.addEventListener('click', handleLogout);

        // --- START: ADD MOBILE DETECT HELPER ---
        function isMobileDevice() {
            return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
        }
        // --- END: ADD MOBILE DETECT HELPER ---
		
        // --- Firestore ---
        function getUserPlansCollectionPath() { if (!userId) throw new Error("User ID is not available."); return `artifacts/${appId}/users/${userId}/studyPlans`; }
		
		function getUserResultsCollectionPath() {
			if (!userId) throw new Error("User ID is not available.");
			return `artifacts/${appId}/users/${userId}/quizResults`;
		}

        // --- MONTH NAV RESTRUCTURE: keep last 3 visible, rest in dropdown ---
        function restructureMonthNav(container, querySnapshot) {
            const allMonthBtns = Array.from(container.querySelectorAll('button[data-month-id]'));
            if (allMonthBtns.length <= 3) return;
            const visibleBtns = allMonthBtns.slice(-3);
            const hiddenBtns = allMonthBtns.slice(0, allMonthBtns.length - 3);
            const existingDropdown = container.querySelector('.month-prev-dropdown-wrapper');
            if (existingDropdown) existingDropdown.remove();
            const wrapper = document.createElement('div');
            wrapper.className = 'month-prev-dropdown-wrapper';
            wrapper.style.cssText = 'position:relative; display:inline-block;';
            const dropBtn = document.createElement('button');
            dropBtn.className = 'action-button action-button-secondary text-xs';
            dropBtn.innerHTML = '<i class="fas fa-history mr-1"></i> Previous Months <i class="fas fa-caret-down ml-1"></i>';
            dropBtn.style.cssText = 'white-space:nowrap;';
            const dropMenu = document.createElement('div');
            dropMenu.className = 'month-prev-dropdown-menu';
            dropMenu.style.display = 'none';
            hiddenBtns.forEach(btn => {
                const item = document.createElement('button');
                item.type = 'button';
                item.textContent = btn.textContent;
                item.dataset.monthId = btn.dataset.monthId;
                item.className = 'month-prev-dropdown-item' + (btn.classList.contains('active-month') ? ' is-active' : '');
                item.addEventListener('click', () => {
                    dropMenu.style.display = 'none';
                    displayMonthPlan(btn.dataset.monthId);
                });
                dropMenu.appendChild(item);
                btn.remove();
            });
            dropBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                dropMenu.style.display = dropMenu.style.display === 'none' ? 'flex' : 'none';
            });
            document.addEventListener('click', () => { dropMenu.style.display = 'none'; });
            wrapper.appendChild(dropBtn);
            wrapper.appendChild(dropMenu);
            if (visibleBtns[0]) {
                container.insertBefore(wrapper, visibleBtns[0]);
            } else {
                container.insertBefore(wrapper, container.firstChild);
            }
        }

        // --- ROW DRAG AND DROP ---
        function initRowDragDrop(monthId, weekId, dayIndex, daySection) {
            const tbody = daySection.querySelector('tbody');
            if (!tbody) return;

            // Make each row draggable only when mousedown on the grip icon
            function setupDraggable() {
                tbody.querySelectorAll('tr').forEach(tr => {
                    tr.setAttribute('draggable', 'false');
                });
                tbody.querySelectorAll('.drag-handle-icon').forEach(icon => {
                    icon.addEventListener('mousedown', (e) => {
                        const tr = icon.closest('tr');
                        if (tr) tr.setAttribute('draggable', 'true');
                    });
                    icon.addEventListener('mouseup', () => {
                        const tr = icon.closest('tr');
                        if (tr && !tr.classList.contains('dragging-row')) tr.setAttribute('draggable', 'false');
                    });
                });
            }
            setupDraggable();

            let dragSrcId = null; // store the tr id

            tbody.addEventListener('dragstart', (e) => {
                const tr = e.target.closest('tr[data-row-index]');
                if (!tr) { e.preventDefault(); return; }
                dragSrcId = tr.id;
                tr.classList.add('dragging-row');
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', tr.dataset.rowIndex);
            });

            tbody.addEventListener('dragend', () => {
                tbody.querySelectorAll('tr').forEach(r => {
                    r.classList.remove('dragging-row', 'drag-over');
                    r.setAttribute('draggable', 'false');
                });
                dragSrcId = null;
            });

            tbody.addEventListener('dragover', (e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                const tr = e.target.closest('tr[data-row-index]');
                if (tr && tr.id !== dragSrcId) {
                    tbody.querySelectorAll('tr').forEach(r => r.classList.remove('drag-over'));
                    tr.classList.add('drag-over');
                }
            });

            tbody.addEventListener('dragleave', (e) => {
                if (!e.relatedTarget || !tbody.contains(e.relatedTarget)) {
                    tbody.querySelectorAll('tr').forEach(r => r.classList.remove('drag-over'));
                }
            });

            tbody.addEventListener('drop', async (e) => {
                e.preventDefault();
                const targetTr = e.target.closest('tr[data-row-index]');
                if (!targetTr || !dragSrcId || targetTr.id === dragSrcId) return;

                tbody.querySelectorAll('tr').forEach(r => r.classList.remove('drag-over', 'dragging-row'));

                const srcTr = document.getElementById(dragSrcId);
                if (!srcTr) return;

                const srcOriginalIdx = parseInt(srcTr.dataset.rowIndex);
                const tgtOriginalIdx = parseInt(targetTr.dataset.rowIndex);

                // DOM reorder
                const allRows = Array.from(tbody.querySelectorAll('tr'));
                const srcPos = allRows.indexOf(srcTr);
                const tgtPos = allRows.indexOf(targetTr);

                if (srcPos < tgtPos) {
                    tbody.insertBefore(srcTr, targetTr.nextSibling);
                } else {
                    tbody.insertBefore(srcTr, targetTr);
                }

                // Update data-row-index attributes
                Array.from(tbody.querySelectorAll('tr')).forEach((r, i) => { r.dataset.rowIndex = i; });

                // Re-setup draggable handles on the reordered rows
                setupDraggable();

                // Save to Firestore
                await saveRowOrderToFirestore(monthId, weekId, dayIndex, srcOriginalIdx, tgtOriginalIdx);
            });
        }

        async function saveRowOrderToFirestore(monthId, weekId, dayIndex, srcIdx, tgtIdx) {
            setSyncStatus('Syncing...', 'yellow');
            const weekDocRef = doc(db, getUserPlansCollectionPath(), monthId, 'weeks', weekId);
            try {
                const weekSnap = await getDoc(weekDocRef);
                if (!weekSnap.exists()) return;
                const days = [...(weekSnap.data().days || [])];
                const day = days[dayIndex];
                if (!day || !day.rows) return;
                const newRows = [...day.rows];
                // Remove from source
                const [moved] = newRows.splice(srcIdx, 1);
                // After removal, if target was after source, its index shifts by -1
                const insertAt = tgtIdx > srcIdx ? tgtIdx - 1 : tgtIdx;
                newRows.splice(insertAt, 0, moved);
                days[dayIndex] = { ...day, rows: newRows };
                await updateDoc(weekDocRef, { days });
                if (activeWeeksDataCache && activeWeeksDataCache[weekId]) {
                    activeWeeksDataCache[weekId].days = days;
                }
                setSyncStatus('Synced', 'green');
            } catch(err) {
                console.error('Error saving row order:', err);
                setSyncStatus('Error', 'red');
            }
        }

        // Load plans AND setup month navigation
        async function loadStudyPlans() {
            if (!currentUser || !userId) return;
            currentMonthPlanDisplay.innerHTML = '<div class="study-plan-loading" role="status"><span class="study-plan-spinner"></span><span>Loading your study plans…</span></div>';
            const plansCollectionPath = getUserPlansCollectionPath();
            const q = query(collection(db, plansCollectionPath), orderBy(documentId(), "asc")); // Order by document ID (YYYY-MM)

            if (unsubscribePlans) unsubscribePlans();

            unsubscribePlans = onSnapshot(q, (querySnapshot) => {
                // Skip nav-bar rebuild triggered by a Done/Undone click writing lastCompletedDay,
                // to avoid a brief layout shift that causes the page to jump and the header to reappear.
                if (window._suppressMonthSnapshot) {
                    return;
                }
                console.log("Received plans snapshot. Number of plans:", querySnapshot.size);
                monthNavButtonsContainer.innerHTML = '';
                // --- START: ADD THIS LINE ---
                const addMonthBtnHTML = isGuestMode ? '' : `<button id="add-month-btn-inline" class="action-button flex items-center gap-1.5"><i class="fas fa-plus-circle text-sm"></i> Add Month</button>`;
                // --- END: ADD THIS LINE ---

                let currentMonthElement = currentMonthPlanDisplay.querySelector('.card[data-month-id]');
                let currentMonthId = currentMonthElement ? currentMonthElement.dataset.monthId : null;
                let monthExists = false;

                // Save scroll position
                let scrollY = window.scrollY;
                let parentContainerRect = monthNavButtonsContainer.getBoundingClientRect();
                let shouldRestoreScroll = scrollY > (parentContainerRect.top + window.scrollY);

                if (querySnapshot.empty) {
                    currentMonthPlanDisplay.replaceChildren(noPlansMessage, selectMonthMessage);
                    noPlansMessage.style.display = 'block';
                    selectMonthMessage.classList.add('hidden');
                    if (unsubscribeActiveMonth) unsubscribeActiveMonth();
                    unsubscribeActiveMonth = null;
                } else {
                    noPlansMessage.style.display = 'none';

                    querySnapshot.forEach((docSnap) => {
                        const monthId = docSnap.id;
                        if (monthId === currentMonthId) monthExists = true;
                        const monthData = docSnap.data();

                        const button = document.createElement('button');
                        button.textContent = monthData.monthName || monthId;
                        button.dataset.monthId = monthId;
                        button.classList.add('action-button', 'action-button-secondary', 'text-xs');
                        if (monthId === currentMonthId) {
                             button.classList.add('active-month');
                             button.classList.remove('action-button-secondary');
                        }
                        button.addEventListener('click', (e) => {
                            e.preventDefault(); // Prevent page jump
                            displayMonthPlan(monthId);
                        });
                        monthNavButtonsContainer.appendChild(button);
						
                    });
						

                    // Restructure month nav: keep last 3, rest in dropdown
                    restructureMonthNav(monthNavButtonsContainer, querySnapshot);

                    // --- MODIFIED BLOCK START ---
                    if (currentMonthId && !monthExists) {
                        // The month we were viewing was deleted. Show the 'select' message.
                        currentMonthPlanDisplay.replaceChildren(selectMonthMessage);
                        selectMonthMessage.classList.remove('hidden');
                        if (unsubscribeActiveMonth) unsubscribeActiveMonth(); // Stop listening to deleted month
                        unsubscribeActiveMonth = null;
                    } else if (!currentMonthId) {
                        // Restore the month containing the last day the user worked on.
                        // If there is no saved day, keep the usual latest-month default.
                        const lastActivity = restoreLastStudyDayOnOpen ? getLastActiveStudyDay() : null;
                        const activityMonthExists = lastActivity && querySnapshot.docs.some(item => item.id === lastActivity.monthId);
                        const defaultMonthId = activityMonthExists ? lastActivity.monthId : querySnapshot.docs[querySnapshot.docs.length - 1].id;
                        console.log("No month selected. Defaulting to last active month:", defaultMonthId);
                        displayMonthPlan(defaultMonthId);
                    }
                    // --- MODIFIED BLOCK END ---
                }
				
				// --- START: FIX ---
                // This line was moved from inside the 'else' block
                // Now it will run even if the querySnapshot is empty
                monthNavButtonsContainer.insertAdjacentHTML('beforeend', addMonthBtnHTML);
                // --- END: FIX ---
				
                // Restore scroll position
                if (shouldRestoreScroll) {
                    console.log("Restoring scroll position to (loadStudyPlans):", scrollY);
                    window.scrollTo({ top: scrollY, behavior: 'auto' }); // Use 'auto' for instant jump
                }
            }, (error) => {
                console.error("Error fetching study plans:", error);
                currentMonthPlanDisplay.innerHTML = '<div class="study-plan-error" role="alert"><strong>প্ল্যান লোড করা যায়নি</strong><p>ইন্টারনেট সংযোগ বা Firebase access পরীক্ষা করে আবার চেষ্টা করুন।</p><button type="button" class="action-button action-button-secondary" onclick="location.reload()">আবার চেষ্টা করুন</button></div>';
                noPlansMessage.style.display = 'none';
                selectMonthMessage.classList.add('hidden');
            });
        }
		

		/**
 * NEW: Performs targeted UI updates for the entire month
 * without a full re-render.
 */
function updateMonthUI(monthId, monthData, weeksData) {
    if (!monthData) return;
    
    const monthElement = document.querySelector(`.card[data-month-id="${monthId}"]`);
    if (!monthElement) return; // Month isn't on the page

    // 1. Update Monthly Progress Trackers
    // --- START: MODIFIED ---
    const monthlyPercent = calculateOverallMonthlyProgress(weeksData);
    const { 
        weekly: lastWeekPercent, 
        daily: lastDayPercent, 
        link: continueLink 
    } = findLastProgressTrackers(monthId, monthData, weeksData);
    // --- END: MODIFIED ---

    updateTracker(monthElement, `#monthly-tracker-${monthId}`, monthlyPercent);
    updateTracker(monthElement, `#weekly-tracker-${monthId}`, lastWeekPercent);
    updateTracker(monthElement, `#daily-tracker-${monthId}`, lastDayPercent, continueLink);

    // 2. Update Weekly Targets & Progress
    for (const weekId of ['week1', 'week2', 'week3', 'week4']) {
        // --- START: MODIFIED ---
        const weekData = weeksData[weekId]; // Get week data from the new object
        // --- END: MODIFIED ---
        
        if (weekData) {
            // Update weekly progress bar
            const weekPerc = calculateWeeklyProgress(weekData);
            const weekBar = monthElement.querySelector(`#week-bar-${monthId}-${weekId}`);
            const weekPercText = monthElement.querySelector(`#week-perc-${monthId}-${weekId}`);
            if (weekBar && weekPercText) {
                weekBar.style.width = `${weekPerc}%`;
                weekBar.style.opacity = weekPerc > 0 ? '1' : '0';
                weekPercText.textContent = `${weekPerc}%`;
            }

            // 3. Update Daily Progress
            weekData.days?.forEach((dayData, dayIndex) => {
                const dayPerc = calculateDailyProgress(dayData);
                const dayBar = monthElement.querySelector(`#day-bar-${monthId}-${weekId}-${dayIndex}`);
                const dayPercText = monthElement.querySelector(`#day-perc-${monthId}-${weekId}-${dayIndex}`);
                if (dayBar && dayPercText) {
                    dayBar.style.width = `${Math.min(dayPerc, 100)}%`;
                    dayBar.style.opacity = dayPerc > 0 ? '1' : '0';
                    dayPercText.textContent = `${dayPerc}%`;
                }

                // 4. Update Row Checkboxes & Classes (if not in edit mode)
                const daySection = monthElement.querySelector(`#day-${monthId}-${weekId}-${dayIndex}`);
                if (daySection && !daySection.classList.contains('editing')) {
                    dayData.rows?.forEach((rowData, rowIndex) => {
                        const row = daySection.querySelector(`tr[data-row-index="${rowIndex}"]`);
                        if (row) {
                            const doneBtn = row.querySelector('.done-btn');
                            if (doneBtn) {
                                doneBtn.classList.toggle('done-btn-completed', rowData.completed);
                                doneBtn.classList.toggle('done-btn-pending', !rowData.completed);
                                doneBtn.innerHTML = rowData.completed
                                    ? '<i class="fas fa-check-circle mr-1"></i> Done'
                                    : '<i class="far fa-circle mr-1"></i> Done';
                            }
                            row.classList.toggle('row-completed', rowData.completed);
                        }
                    });
                }
            });
        }
    }
}

		/**
		 * NEW: Helper function to update a single progress tracker.
		 */
		function updateTracker(container, selector, percentage, continueLink = null) {
			const tracker = container.querySelector(selector);
			if (!tracker) return;

			const score = tracker.querySelector('.tracker-score');
			const progress = tracker.querySelector('.progress');
			const cap = tracker.querySelector('.end-cap');
			const circumference = 408;
			const radius = 65;
			const center = 75;

			// Update text
			score.textContent = percentage + '%';
			
			// Update bar
			const offset = circumference - (circumference * percentage) / 100;
			progress.style.strokeDashoffset = offset;

			// Update cap
			const angle = (percentage / 100) * 360;
			const rads = (angle - 90) * (Math.PI / 180);
			cap.style.left = `${center + radius * Math.cos(rads)}px`;
			cap.style.top = `${center + radius * Math.sin(rads)}px`;
			cap.style.visibility = percentage === 0 ? 'hidden' : 'visible';

			// Update "Continue" button
			const continueBtn = tracker.querySelector('.tracker-continue-btn');
			if (continueLink) {
				if (continueBtn) continueBtn.href = continueLink;
				else tracker.querySelector('.inner-text').insertAdjacentHTML('beforeend', `<a href="${continueLink}" class="tracker-continue-btn">Continue</a>`);
			} else {
				if (continueBtn) continueBtn.remove();
			}
		}
         // Display a specific month's plan
        async function displayMonthPlan(monthId, anchorId = null) {
            if (!currentUser || !userId) return;
             console.log("Displaying plan for month:", monthId);

             // Check if this month is *already* active
             const activeBtn = monthNavButtonsContainer.querySelector('button.active-month');
             const isAlreadyActive = (activeBtn && activeBtn.dataset.monthId === monthId);

             monthNavButtonsContainer.querySelectorAll('button').forEach(btn => {
                 btn.classList.toggle('active-month', btn.dataset.monthId === monthId);
                 btn.classList.toggle('action-button-secondary', btn.dataset.monthId !== monthId);
             });

            if (isAlreadyActive && !anchorId) {
                 // Month is already displayed AND we are NOT trying to
                 // scroll to a new day, so just stop.
                return; 
             }
             // If we are here, it means:
             // 1. We are loading a new month (isAlreadyActive = false)
             // 2. We are RE-loading the current month to show a new day (isAlreadyActive = true, anchorId = true)

             currentMonthPlanDisplay.innerHTML = getStudyPlanSkeleton();
             selectMonthMessage.classList.add('hidden');

             if (unsubscribeActiveMonth) {
                 unsubscribeActiveMonth();
             }

             // --- START: NEW DATA LOADING LOGIC ---
             const monthDocRef = doc(db, getUserPlansCollectionPath(), monthId);

             try {
                 // We will listen to the MONTH document for changes
                 unsubscribeActiveMonth = onSnapshot(monthDocRef, async (monthDocSnap) => {
                     
                     // 1. Check if we should ignore this update
                     // Skip snapshot re-render triggered by checkbox writing lastCompletedDay
                     if (window._suppressMonthSnapshot) {
                         console.log("Skipping snapshot: suppressed during checkbox save.");
                         return;
                     }
                     const activeBtn = monthNavButtonsContainer.querySelector('button.active-month');
                     if (!activeBtn || activeBtn.dataset.monthId !== monthId) {
                         console.log("Snapshot received for non-active month. Ignoring render.");
                         if (unsubscribeActiveMonth) unsubscribeActiveMonth();
                         return;
                     }

                     if (!monthDocSnap.exists()) {
                         console.error("Document for monthId not found (or deleted):", monthId);
                         currentMonthPlanDisplay.innerHTML = '<p class="text-red-500 text-center">This plan was not found.</p>';
                         return;
                     }
                     
                     // 2. Get the main month data (targets, name, etc.)
                     const monthData = monthDocSnap.data();

                     
                     
                     // 3. NOW, fetch all the week documents from the subcollection
                     const weeksCollectionRef = collection(db, monthDocRef.path, 'weeks');
                     const weeksQuerySnapshot = await getDocs(weeksCollectionRef);
                     
                     const weeksData = {}; // This will hold { week1: {days:[]}, week2: {days:[]} }
                     weeksQuerySnapshot.forEach(doc => {
                         weeksData[doc.id] = doc.data();
                     });
                     
					 activeWeeksDataCache = weeksData;
					 window._weeksCache = activeWeeksDataCache;
					 window._currentMonthId = monthId;
					 // Keep the universal (all-months) streak cache in sync with this
					 // month's live data, without an extra Firestore round-trip.
					 if (typeof _mergeMonthIntoAllPlanDaysCache === 'function') _mergeMonthIntoAllPlanDaysCache(monthId, weeksData);
					 // Refresh streak widget now that cache has real data
					 if (typeof checkAndUpdateStreak === 'function') checkAndUpdateStreak();
					 
                     console.log("Fetched month data and", weeksQuerySnapshot.size, "week documents.");

                     // --- FIX: THE BUG ---
                     // This check used to sit BEFORE the cache (activeWeeksDataCache)
                     // was refreshed above, which meant that while ANY day on the
                     // page was in edit mode, this listener would return early and
                     // the local cache would go stale -- not just for the day being
                     // edited, but for the WHOLE month/week. Every save function
                     // (saveDataToFirebase, updateTimerState, deleteDay, addNewDay,
                     // etc.) reads that cache and writes the ENTIRE `days` array
                     // back to Firestore. So: open a day for editing on one device,
                     // let edits happen elsewhere (another tab/browser/guest view)
                     // in the meantime, then click Save -- and that Save would
                     // silently overwrite/erase the other device's changes with
                     // the stale array, even though the local UI showed "Synced"
                     // (its own write really did succeed, it just clobbered data).
                     // That is exactly what caused Firestore to end up missing
                     // data with no error ever being shown.
                     //
                     // Now we only skip the visual re-render while editing (so the
                     // person's typing isn't disrupted), but the cache itself is
                     // always kept in sync with the server in the background.
                     const isCurrentlyEditing = currentMonthPlanDisplay.querySelector('.day-section.editing');
                     if (isCurrentlyEditing) {
                         console.log("Cache refreshed in background. Skipping visual re-render only, because a day is in edit mode.");
                         return;
                     }

                     // 4. Check for structural changes (new/deleted WEEKS)
                     const monthElement = currentMonthPlanDisplay.querySelector(`.card[data-month-id="${monthId}"]`);
                     let structureHasChanged = false;
                     
                    if (monthElement) {
                         // Fix: Don't compare total week counts. Instead, check day counts for all 4 fixed weeks.
                         for (const weekId of ['week1', 'week2', 'week3', 'week4']) {
                             const domDayCount = monthElement.querySelectorAll(`.week-section[data-week-id="${weekId}"] .day-section`).length;
                             const dataDayCount = weeksData[weekId]?.days?.length || 0;
                             
                             if (domDayCount !== dataDayCount) {
                                 structureHasChanged = true;
                                 break;
                             }
                         }
                     }
                     
                     // 5. Decide whether to re-render or do a targeted update
                     if (structureHasChanged || !monthElement) {
                         // --- CASE 1: FULL RE-RENDER ---
                         console.log("Structural change or first load. Performing full re-render.");
                         
                         let scrollY = window.scrollY;
                         let parentContainerRect = currentMonthPlanDisplay.getBoundingClientRect();
                         let shouldRestoreScroll = parentContainerRect.top < 0;

                         currentMonthPlanDisplay.innerHTML = '';
                         // Pass BOTH data objects to the renderer
                         currentMonthPlanDisplay.appendChild(createMonthElement(monthId, monthData, weeksData));
                         if (restoreLastStudyDayOnOpen) restoreLastActiveStudyDay(monthId);
                         if (window.recalcSticky) setTimeout(window.recalcSticky, 50);

                         if (shouldRestoreScroll) {
                             window.scrollTo({ top: scrollY, behavior: 'auto' });
                         } else if (anchorId) {
                             const targetElement = document.getElementById(anchorId);
                             if (targetElement) {
                                 targetElement.scrollIntoView({ behavior: 'smooth', block: 'center' });
                             }
                             anchorId = null;
                         }

                     } else {
                         // --- CASE 2: TARGETED UPDATE ---
                         console.log("Data change detected. Performing targeted UI update.");
                         // Pass BOTH data objects to the updater
                         updateMonthUI(monthId, monthData, weeksData);
                     }
                 });
             } catch (error) {
                 console.error("Error fetching specific month plan:", error);
                 currentMonthPlanDisplay.innerHTML = '<p class="text-red-500 text-center">Error loading this month\'s plan.</p>';
             }
             // --- END: NEW DATA LOADING LOGIC ---
         }


        window.addEventListener('message', (event) => {
            if (event.source !== window.parent || event.origin !== window.location.origin || event.data?.type !== 'classcaddy:studyplan-activate') return;
            restoreLastStudyDayOnOpen = true;
            const lastDay = getLastActiveStudyDay();
            if (!lastDay) return;
            const activeMonth = monthNavButtonsContainer.querySelector('button.active-month')?.dataset.monthId;
            if (activeMonth === lastDay.monthId) restoreLastActiveStudyDay(activeMonth);
            else if (monthNavButtonsContainer.querySelector(`button[data-month-id="${lastDay.monthId}"]`)) displayMonthPlan(lastDay.monthId);
        });

       // 1. This listener OPENS the modal and sets the default date
        document.addEventListener('click', (e) => {
            // Check if the clicked element or its parent is the inline add button
            if (!e.target.matches('#add-month-btn-inline') && !e.target.closest('#add-month-btn-inline')) {
                return; // Not our button, do nothing
            }
            
             e.preventDefault(); // Prevent page jump
             if (!currentUser || !userId) return;

             // --- START: New Logic ---
             
             // 1. Find the last month in the list
             const monthButtons = monthNavButtonsContainer.querySelectorAll('button[data-month-id]');
             let nextYear, nextMonthIndex;

             if (monthButtons.length > 0) {
                 const lastMonthButton = monthButtons[monthButtons.length - 1];
                 const lastMonthId = lastMonthButton.dataset.monthId; // e.g., "2025-11"
                 const parts = lastMonthId.split('-');
                 const lastYear = parseInt(parts[0]);
                 const lastMonth = parseInt(parts[1]) - 1; // 0-indexed (e.g., 10 for November)

                 // 2. Calculate the next month
                 const nextMonthDate = new Date(lastYear, lastMonth);
                 nextMonthDate.setMonth(nextMonthDate.getMonth() + 1); // This handles year rollover
                 
                 nextYear = nextMonthDate.getFullYear();
                 nextMonthIndex = nextMonthDate.getMonth(); // 0-indexed
             } else {
                 // No months exist. Default to the *current* month.
                 const today = new Date();
                 nextYear = today.getFullYear();
                 nextMonthIndex = today.getMonth();
             }

             // 3. Populate the modal
             newMonthSelect.value = nextMonthIndex;
             newMonthYear.value = nextYear;

             // 4. Show the modal
             addMonthModal.style.display = 'block';
             newMonthYear.focus(); // Focus the year input
             // --- END: New Logic ---
        });

        // 2. This listener SAVES the new month from the modal (NOW OPTIMISTIC)
        saveNewMonthBtn.addEventListener('click', async () => {
            if (!currentUser || !userId) return;

            // 1. Get values from modal
            const monthIndex = parseInt(newMonthSelect.value); // 0-11
            const year = parseInt(newMonthYear.value);
            const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

            // 2. Validate
            if (isNaN(year) || year < 2020 || year > 2100) {
                showCustomAlert("Please enter a valid year (e.g., 2025).", "error");
                return;
            }

            // 3. Create names and ID
            const monthName = `${monthNames[monthIndex]} ${year}`;
            const monthId = `${year}-${(monthIndex + 1).toString().padStart(2, '0')}`; // e.g., "2025-12"

            const docRef = doc(db, getUserPlansCollectionPath(), monthId);
            
            // 4. We MUST check for duplicates before proceeding
            const docSnap = await getDoc(docRef);
            if (docSnap.exists()) {
                 showCustomAlert(`Month ID ${monthId} (${monthName}) already exists.`, "error");
                 return; 
            }

            // 5. Create the new data object
            const newPlanData = {
               monthName: monthName,
               createdAt: Timestamp.now()
            };

            // --- START: NEW OPTIMISTIC FLOW ---
            
            // 6. Perform instant UI actions
            showCustomAlert("Month Created Successfully!", "success");
            closeModal('add-month-modal');
            
            // 7. Instantly load the new (empty) month.
            // This will show "Loading..." and set up the listener.
            displayMonthPlan(monthId); 

            // 8. Run the database write in the background (no 'await')
            setDoc(docRef, newPlanData)
                .then(() => {
                    console.log("Background save of new month successful:", monthId);
                    // The onSnapshot listener in displayMonthPlan will automatically
                    // detect this change and render the new month.
                })
                .catch((error) => {
                    // The save FAILED. The user already saw "success", so we must now show a hard error.
                    console.error("Error adding new month in background:", error); 
                    showCustomAlert("CRITICAL ERROR: Could not save new month. Please refresh.", "error");
                    setSyncStatus("Error", "red");
                    // Overwrite the loading screen with an error
                    currentMonthPlanDisplay.innerHTML = '<p class="text-red-500 text-center">Error creating month. Please refresh.</p>';
                });
            // --- END: NEW OPTIMISTIC FLOW ---
        });
		
		showAllVocabBtn.addEventListener('click', displayAllVocabs);
			// --- START: ADD THIS NEW FUNCTION ---
        async function displayAllVocabs() {
            if (!currentUser || !userId) {
                showCustomAlert("Please log in to see your vocabulary list.");
                return;
            }

            const modal = document.getElementById('all-vocab-modal');
            const contentDiv = document.getElementById('vocab-list-content');
            const totalVocabCountSpan = document.getElementById('total-vocab-count');
            
            modal.style.display = "block";
            contentDiv.innerHTML = getListSkeleton();
            if (totalVocabCountSpan) totalVocabCountSpan.textContent = "...";
            setSyncStatus("Loading...", "blue");

            try {
                const plansCollectionPath = getUserPlansCollectionPath();
                const q = query(collection(db, plansCollectionPath), orderBy(documentId(), "asc"));
                const querySnapshot = await getDocs(q);

                let allVocabsHtml = '';
                let totalVocabCount = 0;

                if (querySnapshot.empty) {
                    contentDiv.innerHTML = '<p class="text-center text-gray-500 italic py-10">No study plans found.</p>';
                    if (totalVocabCountSpan) totalVocabCountSpan.textContent = "0";
                    setSyncStatus("Synced", "green");
                    return;
                }

                for (const docSnap of querySnapshot.docs) {
                    const monthId = docSnap.id;
                    const monthData = docSnap.data();
                    const monthName = monthData.monthName || monthId;
                    
                    // --- START: MODIFIED ---
                    // Fetch the weeks subcollection for this month
                    const weeksCollectionRef = collection(db, docSnap.ref.path, 'weeks');
                    const weeksQuerySnapshot = await getDocs(weeksCollectionRef);
                    // --- END: MODIFIED ---

                    for (const weekDocSnap of weeksQuerySnapshot.docs) {
                        const weekId = weekDocSnap.id;
                        const weekData = weekDocSnap.data();
                        if (!weekData || !weekData.days) continue;

                        let weekVocabs = [];
                        for (const day of weekData.days) {
                            for (const row of day.rows) {
                                if (row.subject?.toLowerCase() === 'vocabulary' && row.vocabData) {
                                    weekVocabs.push(...row.vocabData);
                                }
                            }
                        }

                        if (weekVocabs.length > 0) {
                            totalVocabCount += weekVocabs.length;
                            const weekTitle = weekId.replace('week', 'Week ');
                            
                            allVocabsHtml += `<h4>${weekTitle} - ${monthName}</h4>`;
                            allVocabsHtml += `
                                <table>
                                    <thead>
                                        <tr>
                                            <th class="sl-column">SL.</th>
                                            <th>Word</th>
                                            <th>Meaning</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        ${weekVocabs.map((v, index) => `
                                            <tr>
                                                <td class="sl-column">${index + 1}</td>
                                                <td>${escapeHtml(v.word || '')}</td>
                                                <td>${escapeHtml(v.meaning || '')}</td>
                                            </tr>
                                        `).join('')}
                                    </tbody>
                                </table>
                            `;
                        }
                    }
                }

                if (totalVocabCount === 0) {
                    contentDiv.innerHTML = '<p class="text-center text-gray-500 italic py-10">You have not added any vocabularies to your study plans yet.</p>';
                } else {
                    contentDiv.innerHTML = allVocabsHtml;
                }
                
                if (totalVocabCountSpan) totalVocabCountSpan.textContent = totalVocabCount;
                setSyncStatus("Synced", "green");

            } catch (error) {
                console.error("Error fetching all vocabularies:", error);
                contentDiv.innerHTML = '<p class="text-center text-red-500 py-10">Could not load vocabularies. Please try again.</p>';
                if (totalVocabCountSpan) totalVocabCountSpan.textContent = "Error";
                setSyncStatus("Error", "red");
            }
        }
        // --- END: ADD THIS FUNCTION ---
		

		
		
		
        // --- UI Creation ---
        function createMonthElement(monthId, monthData, weeksData) {
            const monthDiv = document.createElement('div');
            monthDiv.className = 'mb-12 p-6 card';
            monthDiv.dataset.monthId = monthId;

            const monthlyPercent = calculateOverallMonthlyProgress(weeksData);
            const { 
                weekly: lastWeekPercent, 
                daily: lastDayPercent, 
                link: continueLink 
            } = findLastProgressTrackers(monthId, monthData, weeksData);

            monthDiv.innerHTML = `
                 <div class="flex justify-between items-start mb-6">
                     <h2 class="text-2xl font-bold text-emerald-600">${monthData.monthName || 'Unnamed Month'} <span class="text-lg text-gray-400 font-normal">(${monthId})</span></h2>
                     
                     <div class="flex items-center gap-2">
                        <button class="action-button action-button-secondary text-xs view-month-summary-btn" style="height: 32px;">
                            <i class="fas fa-table mr-1"></i> Month Summary
                        </button>
                        ${isGuestMode ? '' : '<button class="icon-button delete-month-btn" title="Delete Month"><i class="fas fa-trash-alt text-red-500"></i></button>'}
                     </div>
                     </div>

                 <div class="progress-trackers-container mb-10" data-month-id="${monthId}">
                    ${createTrackerHTML(
                        `daily-tracker-${monthId}`, 
                        'Last Day',
                        lastDayPercent,
                        '#ff007f', 
                        '#a85eff',
                        continueLink
                    )}
                    ${createTrackerHTML(
                        `weekly-tracker-${monthId}`, 
                        'Last Week',
                        lastWeekPercent,
                        '#00ffb9', 
                        '#6a5eff'
                    )}
                    ${createTrackerHTML(
                        `monthly-tracker-${monthId}`, 
                        'Monthly Progress',
                        monthlyPercent,
                        '#2e8bff', 
                        '#00c3ff'
                    )}
                 </div>

                 <div class="space-y-8 weekly-plans-container">
                    ${[1, 2, 3, 4].map(weekNum => {
                        const weekId = `week${weekNum}`;
                        return createWeekElement(monthId, weekId, weeksData[weekId], `week-${monthId}-${weekId}`);
                    }).join('')}
                </div>`

             // --- START: ADD LISTENER FOR NEW BUTTON ---
             monthDiv.querySelector('.view-month-summary-btn').addEventListener('click', () => {
                 openMonthSummaryModal(monthId);
             });
             // --- END: ADD LISTENER FOR NEW BUTTON ---

             if (!isGuestMode) {
                 monthDiv.querySelector('.delete-month-btn').addEventListener('click', () => confirmDeleteMonth(monthId, monthData.monthName || monthId));
             }
             
             attachWeekEventListeners(monthDiv, monthId);

             animateTrackers(monthDiv);

             setTimeout(tickAllTimers, 0);
             
             return monthDiv;
        }

        function createWeekElement(monthId, weekId, weekData, sectionId) {
            // weekData is now the doc { days: [...] } or undefined if it doesn't exist
            const daysHtml = weekData?.days?.length > 0
                ? weekData.days.map((dayData, index) => createDayElement(monthId, weekId, index, dayData)).join('')
                : '<p class="text-gray-500 italic text-sm py-4 text-center">No days added yet.</p>';
            const totalDays = weekData?.days?.length || 0;
            
            const initialProgress = calculateWeeklyProgress(weekData);
            const headerHeight = (pageHeader.classList.contains('header-hidden') ? 0 : (pageHeader.offsetHeight || 65)) + 'px';

            return `
                <div id="${sectionId}" class="bg-white/60 border border-gray-200 p-4 rounded-lg shadow week-section" data-week-id="${weekId}">
                    <div class="flex justify-between items-center mb-4">
                        <h3 class="text-lg font-semibold text-emerald-700 capitalize">${weekId.replace('week', 'Week ')} Plan</h3>
                        <button class="action-button action-button-secondary text-xs study-time-report-btn" data-week-id="${weekId}">
                            <i class="fas fa-chart-bar mr-1"></i> Study Time Report
                        </button>
                    </div>
                    
                    <div class="sticky-progress-wrapper" style="top: ${headerHeight};">
                        <div class="flex justify-between text-xs text-gray-500">
                            <span>Weekly Progress</span>
                            <span id="week-perc-${monthId}-${weekId}" class="progress-percentage font-medium">${initialProgress}%</span>
                        </div>
                        
                        <div class="progress-bar-container w-full"> 
                            <div id="week-bar-${monthId}-${weekId}" class="progress-bar-fill progress-bar-weekly" style="width: ${initialProgress}%;"></div> 
                        </div>
                    </div>
                    <div class="days-container space-y-6 mt-4"> ${daysHtml} </div>
                     ${isGuestMode ? '' : (totalDays < 7 ? (totalDays > 0 ? `<button class="add-day-btn w-full mt-4" data-week-id="${weekId}"><i class="fas fa-plus"></i> Add New Day</button>` : `<button class="action-button mt-4 add-first-day-btn" data-week-id="${weekId}"><i class="fas fa-calendar-plus mr-2"></i> Add First Day</button>`) : '<p class="text-center text-xs text-gray-400 mt-4">Maximum 7 days reached for this week.</p>')}
                </div>`;
        }

        function createDayElement(monthId, weekId, dayIndex, dayData) {
             const tableId = `table-${monthId}-${weekId}-${dayIndex}`;
             const initialDayProgress = calculateDailyProgress(dayData);
             
             // --- START: NEW HTML STRUCTURE ---
             return `
                 <div class="day-section is-collapsed" id="day-${monthId}-${weekId}-${dayIndex}" data-day-index="${dayIndex}"> 
                     
                     <div class="day-section-header sticky-day-row">
                         
                         <div class="day-header-title">
                             <h4 class="font-semibold text-gray-700">Day ${dayData.dayNumber}</h4>
                             ${isGuestMode ? '' : '<button class="icon-button delete-day-btn hidden" title="Delete Day"><i class="fas fa-calendar-times text-red-500"></i></button>'}
                         </div>
                         
                         <div class="day-header-progress day-progress-wrapper" data-day-index="${dayIndex}">
                             <div class="day-progress-top-row">
                                 <span class="day-date-label" data-month-id="${monthId}" data-week-id="${weekId}" data-day-index="${dayIndex}" title="Double-click to edit date" style="cursor:pointer; font-weight:600; color:#6b7280;">${dayData.date ? (() => { try { const [y,m,d] = dayData.date.split('-').map(Number); const dd=String(d).padStart(2,'0');const mm=String(m).padStart(2,'0');return `${dd}/${mm}/${y}`; } catch(e) { return dayData.date; } })() : '<span style=\'color:#d1d5db;font-style:italic;\'>Set date</span>'}</span>
                                 <div class="day-main-timer-widget timer-widget" data-timer-scope="day" data-month-id="${monthId}" data-week-id="${weekId}" data-day-index="${dayIndex}">
                                     <i class="fas fa-stopwatch timer-icon"></i>
                                     <div class="timer-display-group">
                                         <span class="timer-title">Current</span>
                                         <span class="timer-display" data-role="session">00:00:00</span>
                                     </div>
                                     <button class="icon-button timer-startpause-btn" title="Start/Pause" data-action="startpause"><i class="fas fa-play"></i></button>
                                     <button class="icon-button timer-end-btn" title="Reset" data-action="end"><i class="fas fa-stop"></i></button>
                                     <span class="timer-total-label">Total Today:</span>
                                     <div class="timer-display-group">
                                         <span class="timer-title">Total</span>
                                         <span class="timer-display timer-total" data-role="total">00:00:00</span>
                                     </div>
                                 </div>
                                 <span id="day-perc-${monthId}-${weekId}-${dayIndex}" class="progress-percentage font-medium">${initialDayProgress}%</span>
                             </div>
                             <div class="progress-bar-container w-full"> 
                                 <div id="day-bar-${monthId}-${weekId}-${dayIndex}" class="progress-bar-fill progress-bar-daily" style="width: ${Math.min(initialDayProgress, 100)}%;"></div> 
                             </div>
                         </div>

                         <div class="day-header-actions">
                             ${isGuestMode ? '' : '<button class="action-button action-button-secondary text-xs edit-day-btn"><i class="fas fa-pencil-alt mr-1"></i> Edit</button>'}
                             ${isGuestMode ? '' : '<button class="action-button text-xs save-day-btn hidden"><i class="fas fa-save mr-1"></i> Save</button>'}
                         </div>
                         
                         <button class="day-toggle-btn" title="Expand/Collapse">
                             <i class="fas fa-chevron-down fa-lg"></i>
                         </button>

                     </div>
                     
                     <div class="day-section-body">
                         
                         <table class="w-full text-sm text-left text-gray-600 study-table" id="${tableId}">
                             <thead class="text-xs text-gray-500 uppercase">
                                 <tr>
                                     <th scope="col" class="px-3 py-2 md:w-[10%] text-center">Subject</th>
                                     <th scope="col" class="px-3 py-2 md:w-[28%] text-center">Topic / Vocab</th>
                                     <th scope="col" class="px-3 py-2 questions-col text-center">Questions</th>
                                     <th scope="col" class="px-3 py-2 test-col text-center">Test</th>
                                     <th scope="col" class="px-3 py-2 md:w-[20%] text-center">Timer</th>
                                     <th scope="col" class="px-3 py-2 w-[5%] md:w-[5%] center-cell text-center">Done</th>
                                     <th scope="col" class="px-3 py-2 w-[10%] md:w-[5%] center-cell completion-perc-header hidden text-center">out of 100%</th>
                                     <th scope="col" class="px-3 py-2 w-[5%] md:w-[5%] center-cell actions-header hidden text-center"></th> 
                                 </tr>
                             </thead>
                             <tbody> ${dayData.rows?.map((rowData, rowIndex) => createTableRow(monthId, weekId, dayIndex, rowIndex, rowData, false)).join('') || ''} </tbody>
                         </table>
                         
                         <div class="edit-mode-controls hidden mt-3 flex flex-wrap gap-2 justify-between items-center">
                             <div class="flex flex-wrap gap-2"> 
                                 <button class="action-button action-button-secondary text-xs add-normal-row-btn"><i class="fas fa-plus mr-1"></i> Add Row</button>
                                 <button class="action-button action-button-secondary text-xs add-vocab-row-btn"><i class="fas fa-book mr-1"></i> Add Vocabulary</button>
                             </div>
                         </div>
                         
                     </div>
                     </div>`;
             // --- END: NEW HTML STRUCTURE ---
        }

        function createTableRow(monthId, weekId, dayIndex, rowIndex, rowData, isEditing) {
             const uniqueRowId = `row-${monthId}-${weekId}-${dayIndex}-${rowIndex}`;
             const isVocabRow = rowData.subject?.toLowerCase() === 'vocabulary';

             let topicContent = '';
             if (isEditing) {
                 if (isVocabRow) {
                     topicContent = `<div class="vocab-edit-container space-y-2">`;
                     (rowData.vocabData || [{ word: '', meaning: '', antonym: '' }]).forEach((pair, pairIndex) => {
                         topicContent += `
                             <div class="vocab-pair" data-pair-index="${pairIndex}">
                                 <input type="text" class="vocab-input vocab-word-input" placeholder="Word" value="${escapeHtml(pair.word || '')}">
                                 <input type="text" class="vocab-input vocab-meaning-input" placeholder="Meaning" value="${escapeHtml(pair.meaning || '')}">
                                 <input type="text" class="vocab-input vocab-antonym-input" placeholder="Antonym" value="${escapeHtml(pair.antonym || '')}">
                                 <button type="button" class="icon-button delete-vocab-pair-btn" title="Delete Pair"><i class="fas fa-times text-red-500"></i></button>
                             </div>`;
                     });
                     // --- MODIFIED BLOCK TO ADD BUTTON ---
                     topicContent += `<div class="flex items-center gap-2 mt-2 vocab-button-container">
                                        <button type="button" class="icon-button add-vocab-pair-btn" title="Add Word/Meaning Pair"><i class="fas fa-plus-circle text-emerald-500"></i></button>
                                        <button type="button" class="action-button action-button-secondary add-vocab-code-btn" style="padding: 4px 8px; font-size: 0.75rem;"><i class="fas fa-code mr-1"></i> Add with Code</button>
                                        <button type="button" class="action-button action-button-secondary add-story-btn" style="padding: 4px 8px; font-size: 0.75rem;"><i class="fas fa-feather-alt mr-1"></i> Story</button>
                                        </div>
                                </div>`; // Closed container
                     // --- END MODIFIED BLOCK ---
                 } else {
                     topicContent = `<textarea class="editable-input topic-input text-xs" rows="2" placeholder="Topic details...">${escapeHtml(rowData.topic || '')}</textarea>`;
                 }
             } else {
                 if (isVocabRow) {
                     topicContent = generateVocabHtml(rowData.vocabData);
                 } else {
                     topicContent = `<span class="topic-display">${escapeHtml(rowData.topic || '-')}</span>`;
                 }
             }

             // --- NEW BUTTONS LOGIC ---
             // --- NEW BUTTONS LOGIC ---
             let buttonsHtml = '';
             if (!isEditing && isVocabRow) {
                 if (rowData.story) {
                    buttonsHtml += `<button class="action-button action-button-secondary text-xs read-story-btn"><i class="fas fa-book-open mr-1"></i> Read Story</button>`;
                 }
                 // Vocab Quiz button logic removed from here
             }
			
			
			
             const completedClass = (!isEditing && rowData.completed) ? 'row-completed' : '';

             // --- START: Req 1 - Button logic for new columns ---
             let questionsCellHtml = '';
             let testCellHtml = '';

             if (isEditing) {
                // Edit Mode: Check if questions already exist
                const hasMcqs = rowData.mcqData && rowData.mcqData.length > 0;
                const btnText = hasMcqs ? 'Edit Qs' : 'Add Qs';
                const btnIcon = hasMcqs ? 'fa-pencil-alt' : 'fa-plus';
                
                questionsCellHtml = `<button class="action-button add-row-mcq-btn" data-row-index="${rowIndex}"><i class="fas ${btnIcon} mr-1"></i> ${btnText}</button>`;
             } else {
                // Normal Mode: Show "View Qs" and "Quiz" buttons if data exists
                if (rowData.mcqData && rowData.mcqData.length > 0) {
                    questionsCellHtml = `<button class="action-button view-row-mcq-btn" data-row-index="${rowIndex}"><i class="fas fa-eye mr-1"></i> View Qs</button>`;
                    
                    if (rowData.mcqData.length >= 1) { // 1 বা তার বেশি প্রশ্ন থাকলেই কুইজ বাটন দেখাবে
                        // --- START: MODIFIED ---
                        // Added classes and style to match the vocab quiz button
                        testCellHtml = `<button class="action-button action-button-secondary text-xs test-row-mcq-btn" data-row-index="${rowIndex}" style="border-color: #6366f1; color: #4f46e5;">
                                            <i class="fas fa-question-circle mr-1"></i> Quiz
                                        </button>`;
                        // --- END: MODIFIED ---
                    }
                }

                // --- START: ADDED THIS BLOCK ---
                // If it's a Vocab row, show the Vocab Quiz button in this column
                if (isVocabRow && rowData.vocabData && rowData.vocabData.length >= 4) {
                    testCellHtml = `<button class="action-button action-button-secondary text-xs quiz-btn" style="border-color: #6366f1; color: #4f46e5;"><i class="fas fa-question-circle mr-1"></i> Quiz</button>`;
                }
                // --- END: ADDED THIS BLOCK ---
             }
             // --- END: Req 1 ---

             const hasVocabItems = isVocabRow && rowData.vocabData && rowData.vocabData.length > 0;

             return `
                 <tr id="${uniqueRowId}" data-row-index="${rowIndex}" class="${isEditing ? 'editing-mode' : ''} ${isVocabRow ? 'vocab-row' : 'normal-row'} ${completedClass}" ${hasVocabItems ? 'data-vocab-collapsed="true" style="cursor:pointer;"' : ''}>
                     <td class="px-3 py-2 align-top subject-cell" data-label="Subject" style="position:relative;">
                        <span class="drag-handle-icon" title="Drag to reorder" style="position:absolute;left:4px;top:50%;transform:translateY(-50%);cursor:grab;color:#d1d5db;font-size:0.7rem;line-height:1;user-select:none;z-index:1;" onmouseenter="this.style.color='#9ca3af'" onmouseleave="this.style.color='#d1d5db'">
                            <i class="fas fa-grip-vertical"></i>
                        </span>
                        <div style="padding-left:14px;">
                        ${isEditing ? `<input type="text" class="editable-input subject-input" placeholder="Subject" value="${escapeHtml(rowData.subject || '')}" ${isVocabRow ? 'readonly style="background-color:#e5e7eb;"' : ''}>` : `<span class="subject-display font-medium text-gray-700">${escapeHtml(rowData.subject || '-')}</span>`}
                        </div>
                     </td>
                     <td class="px-3 py-2 align-top vocab-topic-cell" data-label="Topic / Vocab"> 
                        <div class="vocab-expandable-content" ${hasVocabItems ? 'style="display:none"' : ''}>
                        ${topicContent}
                        ${buttonsHtml ? `<div class="flex gap-2 mt-2 flex-wrap">${buttonsHtml}</div>` : ''}
                        </div>
                        ${hasVocabItems ? `<span class="vocab-collapsed-hint" style="font-size:0.7rem;color:#9ca3af;font-style:italic;">${(rowData.vocabData||[]).length} words — click to expand</span>` : ''}
                     </td>
                     <td class="px-3 py-2 align-middle questions-col" data-label="Questions">
                        ${questionsCellHtml}
                     </td>
                     <td class="px-3 py-2 align-middle test-col" data-label="Test">
                        ${testCellHtml}
                     </td>
                     <td class="px-3 py-2 align-middle" data-label="Timer">
                        <div class="row-timer-widget timer-widget" data-timer-scope="row" data-month-id="${monthId}" data-week-id="${weekId}" data-day-index="${dayIndex}" data-row-index="${rowIndex}">
                            <div class="timer-display-group">
                                <span class="timer-title">Total</span>
                                <span class="timer-display timer-total" data-role="total">00:00:00</span>
                            </div>
                            ${isVocabRow ? `<button class="icon-button timer-total-edit-btn" title="Edit total time" data-action="edit-total" tabindex="-1"><i class="fas fa-pencil-alt"></i></button>` : ''}
                            <div class="timer-display-group">
                                <span class="timer-title">Current</span>
                                <span class="timer-display" data-role="session">00:00:00</span>
                            </div>
                            <button class="icon-button timer-startpause-btn" title="Start/Pause" data-action="startpause"><i class="fas fa-play"></i></button>
                            <button class="icon-button timer-end-btn" title="Reset" data-action="end"><i class="fas fa-stop"></i></button>
                        </div>
                     </td>
                     <td class="px-3 py-2 align-middle center-cell" data-label="Done">
                        ${isEditing || isGuestMode
                            ? `<button type="button" class="done-btn done-btn-disabled" disabled>${rowData.completed ? '<i class="fas fa-check-circle mr-1"></i> Done' : '<i class="far fa-circle mr-1"></i> Done'}</button>`
                            : `<button type="button" class="done-btn ${rowData.completed ? 'done-btn-completed' : 'done-btn-pending'}" data-row-index="${rowIndex}">
                                ${rowData.completed
                                    ? '<i class="fas fa-check-circle mr-1"></i> Done'
                                    : '<i class="far fa-circle mr-1"></i> Done'}
                               </button>`
                        }
                     </td>
                      <td class="px-3 py-2 align-middle center-cell completion-perc-cell ${isEditing ? '' : 'hidden'}" data-label="%"> ${isEditing ? `<input type="text" inputmode="decimal" class="editable-input completion-perc-input w-16 text-center text-xs" placeholder="%" value="${rowData.completionPercentage ?? ''}">` : ''}
                      </td>
                     <td class="px-3 py-2 align-middle center-cell actions-cell ${isEditing ? '' : 'hidden'}" data-label="Actions"> ${isEditing ? `<button class="icon-button delete-row-btn" title="Delete Row"><i class="fas fa-trash-alt text-red-500"></i></button>` : ''}
                     </td>
                 </tr>
             `;
        }


        // Generate Vocab HTML with new Tooltip style
        function generateVocabHtml(vocabData) {
            if (!vocabData || vocabData.length === 0) return '-';

            // এই Regex গ্লোবাল স্কোপে ডিফাইন করা আছে (লাইন ১০১)
            // const banglaRegex = /[\u0980-\u09FF]/; 

            const wordsHtml = vocabData.map(v => {
                const meaningStr = v.meaning || 'No meaning';
                let meaningHtml = '';

                const hyphenIndex = meaningStr.indexOf('-');
                
                // চেক করুন হাইফেন আছে কি না
                if (hyphenIndex > 0 && hyphenIndex < meaningStr.length - 1) {
                    let part1 = meaningStr.substring(0, hyphenIndex).trim();
                    let part2 = meaningStr.substring(hyphenIndex + 1).trim();

                    // কোন অংশটি বাংলা তা চেক করুন
                    const part1IsBangla = banglaRegex.test(part1);
                    const part2IsBangla = banglaRegex.test(part2);

                    if (part1IsBangla && !part2IsBangla) {
                        // ফরম্যাট: বাংলা - English
                        meaningHtml = `<span class="bangla-meaning-text">${escapeHtml(part1)}</span> - <span class="english-meaning-text">${escapeHtml(part2)}</span>`;
                    } else if (!part1IsBangla && part2IsBangla) {
                        // ফরম্যাট: English - বাংলা
                        meaningHtml = `<span class="english-meaning-text">${escapeHtml(part1)}</span> - <span class="bangla-meaning-text">${escapeHtml(part2)}</span>`;
                    } else {
                        // যদি উভয়ই বাংলা হয় বা কোনোটিই না হয়
                        if (part1IsBangla) part1 = `<span class="bangla-meaning-text">${escapeHtml(part1)}</span>`;
                        if (part2IsBangla) part2 = `<span class="bangla-meaning-text">${escapeHtml(part2)}</span>`;
                        meaningHtml = `${part1} - ${part2}`;
                    }
                } else {
                    // কোনো হাইফেন নেই, পুরো স্ট্রিং চেক করুন
                    if (banglaRegex.test(meaningStr)) {
                        meaningHtml = `<span class="bangla-meaning-text">${escapeHtml(meaningStr)}</span>`;
                    } else {
                        meaningHtml = escapeHtml(meaningStr);
                    }
                }

                // Append the antonym, if one is set, as " @ Antonym"
                if (v.antonym && v.antonym.trim()) {
                    meaningHtml += ` <span class="vocab-antonym-text">@ ${escapeHtml(v.antonym.trim())}</span>`;
                }

                return `<div class="vocab-word" tabindex="0">
                    ${escapeHtml(v.word || '')}
                    <span class="vocab-meaning">${meaningHtml}</span>
                 </div>`;
            }).join(''); // Join with no space, margin will handle it
            
            // Return the words inside our new flex container
            return `<div class="vocab-container">${wordsHtml}</div>`;
        }

        function escapeHtml(unsafe) {
            if (unsafe === null || unsafe === undefined) return '';
             return unsafe.toString().replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#039;");
        }

        // --- TIMER FEATURE: HELPERS ---
        function formatTimerHMS(totalSeconds) {
            totalSeconds = Math.max(0, Math.floor(totalSeconds || 0));
            const h = Math.floor(totalSeconds / 3600);
            const m = Math.floor((totalSeconds % 3600) / 60);
            const s = totalSeconds % 60;
            const pad = (n) => String(n).padStart(2, '0');
            return `${pad(h)}:${pad(m)}:${pad(s)}`;
        }

        function getDefaultTimerObj() {
            return { sessionSeconds: 0, totalSeconds: 0, isRunning: false, startedAt: null };
        }

        // Returns { session, total } live seconds, accounting for an in-progress run
        function getTimerLiveValues(timerObj) {
            if (!timerObj) return { session: 0, total: 0 };
            let session = timerObj.sessionSeconds || 0;
            let total = timerObj.totalSeconds || 0;
            if (timerObj.isRunning && timerObj.startedAt) {
                const elapsed = Math.max(0, (Date.now() - timerObj.startedAt) / 1000);
                session += elapsed;
                total += elapsed;
            }
            return { session, total };
        }
        // Expose for module-level streak functions
        window._getTimerLiveValues = getTimerLiveValues;
        window._getDefaultTimerObj = getDefaultTimerObj;

        function getDaySectionTimerObjects(monthId, weekId, dayIndex) {
            let dayData = null;
            if (activeWeeksDataCache && activeWeeksDataCache[weekId] && activeWeeksDataCache[weekId].days) {
                dayData = activeWeeksDataCache[weekId].days[dayIndex];
            }
            return dayData || null;
        }

        // Renders/refreshes the live display of every timer widget currently on screen
        function tickAllTimers() {
            document.querySelectorAll('.timer-widget').forEach(widget => {
                const monthId = widget.dataset.monthId;
                const weekId = widget.dataset.weekId;
                const dayIndex = parseInt(widget.dataset.dayIndex);
                const dayData = getDaySectionTimerObjects(monthId, weekId, dayIndex);
                if (!dayData) return;

                const sessionEl = widget.querySelector('[data-role="session"]');
                const totalEl = widget.querySelector('[data-role="total"]');
                const startPauseBtn = widget.querySelector('.timer-startpause-btn i');

                if (widget.dataset.timerScope === 'row') {
                    const rowTimer = dayData.rows?.[parseInt(widget.dataset.rowIndex)]?.timer || getDefaultTimerObj();
                    const { session, total } = getTimerLiveValues(rowTimer);
                    if (sessionEl) sessionEl.textContent = formatTimerHMS(session);
                    if (totalEl && !totalEl.classList.contains('editing')) totalEl.textContent = formatTimerHMS(total);
                    if (startPauseBtn) startPauseBtn.className = rowTimer.isRunning ? 'fas fa-pause' : 'fas fa-play';
                    widget.classList.toggle('timer-running', !!rowTimer.isRunning);
                } else {
                    const dayTimer = dayData.dayTimer || getDefaultTimerObj();
                    const { session: daySession, total: dayTotal } = getTimerLiveValues(dayTimer);
                    if (sessionEl) sessionEl.textContent = formatTimerHMS(daySession);
                    if (startPauseBtn) startPauseBtn.className = dayTimer.isRunning ? 'fas fa-pause' : 'fas fa-play';
                    widget.classList.toggle('timer-running', !!dayTimer.isRunning);

                    // Day's overall total = sum of all row totals + day main timer total
                    let grandTotal = dayTotal;
                    (dayData.rows || []).forEach(row => {
                        grandTotal += getTimerLiveValues(row.timer).total;
                    });
                    if (totalEl && !totalEl.classList.contains('editing')) totalEl.textContent = formatTimerHMS(grandTotal);
                }
            });

            // Keep the streak/daily-goal widget in sync with live timer values
            // (handles running timers so the progress bar moves in real time).
            if (typeof checkAndUpdateStreak === 'function') checkAndUpdateStreak();
        }

        // Tick every second for live-updating displays
        setInterval(tickAllTimers, 1000);

        // Persist a timer state change (start/pause/reset) to Firestore and update cache
        async function updateTimerState(monthId, weekId, dayIndex, rowIndex, action) {
            try {
                const weekDocRef = doc(db, getUserPlansCollectionPath(), monthId, 'weeks', weekId);

                let daysArray;
                if (activeWeeksDataCache && activeWeeksDataCache[weekId] && activeWeeksDataCache[weekId].days) {
                    daysArray = JSON.parse(JSON.stringify(activeWeeksDataCache[weekId].days));
                } else {
                    const weekDocSnap = await getDoc(weekDocRef);
                    if (!weekDocSnap.exists()) throw new Error("Week document not found.");
                    daysArray = weekDocSnap.data().days || [];
                }

                const dayData = daysArray[dayIndex];
                if (!dayData) throw new Error("Day data not found.");

                let timerObj;
                if (rowIndex === null || rowIndex === undefined) {
                    if (!dayData.dayTimer) dayData.dayTimer = getDefaultTimerObj();
                    timerObj = dayData.dayTimer;
                } else {
                    if (!dayData.rows[rowIndex].timer) dayData.rows[rowIndex].timer = getDefaultTimerObj();
                    timerObj = dayData.rows[rowIndex].timer;
                }

                // Normalize older data that may not have sessionSeconds
                if (typeof timerObj.sessionSeconds !== 'number') timerObj.sessionSeconds = timerObj.totalSeconds || 0;

                // Collect other week documents that need updating (if a different running timer gets paused)
                const otherWeeksToSave = {}; // weekId -> daysArray

                if (action === 'startpause' && !timerObj.isRunning) {
                    // About to START this timer: pause any other timer that's currently running (across the whole cache)
                    if (activeWeeksDataCache) {
                        for (const otherWeekId in activeWeeksDataCache) {
                            const otherDays = activeWeeksDataCache[otherWeekId]?.days;
                            if (!otherDays) continue;

                            // Use the freshly-cloned array for the current week; clone others as needed
                            const daysRef = (otherWeekId === weekId) ? daysArray : JSON.parse(JSON.stringify(otherDays));
                            let changed = false;

                            daysRef.forEach((d, dIdx) => {
                                // Day main timer
                                if (d.dayTimer && d.dayTimer.isRunning) {
                                    if (!(otherWeekId === weekId && dIdx === dayIndex && (rowIndex === null || rowIndex === undefined))) {
                                        const { session, total } = getTimerLiveValues(d.dayTimer);
                                        d.dayTimer.sessionSeconds = session;
                                        d.dayTimer.totalSeconds = total;
                                        d.dayTimer.isRunning = false;
                                        d.dayTimer.startedAt = null;
                                        changed = true;
                                    }
                                }
                                // Row timers
                                (d.rows || []).forEach((r, rIdx) => {
                                    if (r.timer && r.timer.isRunning) {
                                        if (!(otherWeekId === weekId && dIdx === dayIndex && rIdx === rowIndex)) {
                                            const { session, total } = getTimerLiveValues(r.timer);
                                            r.timer.sessionSeconds = session;
                                            r.timer.totalSeconds = total;
                                            r.timer.isRunning = false;
                                            r.timer.startedAt = null;
                                            changed = true;
                                        }
                                    }
                                });
                            });

                            if (otherWeekId === weekId) {
                                daysArray = daysRef;
                            } else if (changed) {
                                otherWeeksToSave[otherWeekId] = daysRef;
                                activeWeeksDataCache[otherWeekId].days = daysRef;
                            }
                        }
                    }
                }

                if (action === 'startpause') {
                    if (timerObj.isRunning) {
                        // Pause: fold elapsed time into both session and total
                        const { session, total } = getTimerLiveValues(timerObj);
                        timerObj.sessionSeconds = session;
                        timerObj.totalSeconds = total;
                        timerObj.isRunning = false;
                        timerObj.startedAt = null;
                    } else {
                        // Start (resume)
                        timerObj.isRunning = true;
                        timerObj.startedAt = Date.now();
                    }
                } else if (action === 'end') {
                    // Reset only the running session timer to 00:00:00; main total is preserved
                    const { total } = getTimerLiveValues(timerObj);
                    timerObj.totalSeconds = total;
                    timerObj.sessionSeconds = 0;
                    timerObj.isRunning = false;
                    timerObj.startedAt = null;
                }

                // Update cache
                if (activeWeeksDataCache && activeWeeksDataCache[weekId]) {
                    activeWeeksDataCache[weekId].days = daysArray;
                }

                tickAllTimers();
                if (typeof tickFullscreenTimer === 'function') tickFullscreenTimer();
                if (typeof syncMiniTimerDisplay === 'function') syncMiniTimerDisplay();

                if (isGuestMode) return;

                const savePromises = [updateDoc(weekDocRef, { days: daysArray })];
                for (const otherWeekId in otherWeeksToSave) {
                    const otherWeekDocRef = doc(db, getUserPlansCollectionPath(), monthId, 'weeks', otherWeekId);
                    savePromises.push(updateDoc(otherWeekDocRef, { days: otherWeeksToSave[otherWeekId] }));
                }
                await Promise.all(savePromises);
            } catch (error) {
                console.error("Error updating timer state:", error);
                showCustomAlert("Error updating timer.", "error");
            }
        }

        // Click handler for timer widget buttons (delegated)
        document.addEventListener('click', function(e) {
            const btn = e.target.closest('.timer-widget button');
            if (!btn) return;
            const widget = btn.closest('.timer-widget');
            const action = btn.dataset.action;
            const monthId = widget.dataset.monthId;
            const weekId = widget.dataset.weekId;
            const dayIndex = parseInt(widget.dataset.dayIndex);
            const rowIndex = widget.dataset.timerScope === 'row' ? parseInt(widget.dataset.rowIndex) : null;

            if (action === 'edit-total') {
                const totalEl = widget.querySelector('.timer-total[data-role="total"]');
                if (totalEl) {
                    enterTimerTotalEditMode(totalEl, widget);
                }
                return;
            }

            updateTimerState(monthId, weekId, dayIndex, rowIndex, action);
        });

        // Double-click handler: open fullscreen timer modal (Current) or edit total time (Total)
        // ---- Day date label dblclick edit ----
        function openDayDateEdit(labelEl) {
            if (labelEl.querySelector('input')) return; // already editing
            const monthId = labelEl.dataset.monthId;
            const weekId = labelEl.dataset.weekId;
            const dayIndex = parseInt(labelEl.dataset.dayIndex);
            // Get current stored YYYY-MM-DD
            const daySection = document.getElementById(`day-${monthId}-${weekId}-${dayIndex}`);
            let currentISO = '';
            if (daySection) {
                // Try to find it from cache
                const weekCache = activeWeeksDataCache && activeWeeksDataCache[weekId];
                if (weekCache && weekCache.days && weekCache.days[dayIndex]) {
                    currentISO = weekCache.days[dayIndex].date || '';
                }
            }
            const prevHTML = labelEl.innerHTML;
            // Convert stored YYYY-MM-DD to dd/mm/yyyy for display in input
            let initialDisplay = '';
            if (currentISO) {
                try {
                    const [y, m, d] = currentISO.split('-').map(Number);
                    initialDisplay = `${String(d).padStart(2,'0')}/${String(m).padStart(2,'0')}/${y}`;
                } catch(e) { initialDisplay = ''; }
            }
            labelEl.innerHTML = `<input type="text" class="day-date-input" value="${initialDisplay}" placeholder="dd/mm/yyyy" maxlength="10" style="font-size:0.75rem;border:1px solid #6366f1;border-radius:4px;padding:2px 6px;color:#374151;background:#fff;cursor:text;width:100px;outline:none;letter-spacing:0.05em;">`;
            const inp = labelEl.querySelector('input');
            inp.focus();
            inp.select();
            inp.addEventListener('click', ev => ev.stopPropagation());
            inp.addEventListener('dblclick', ev => ev.stopPropagation());

            // Auto-format dd/mm/yyyy as the user types
            inp.addEventListener('input', (ev) => {
                let raw = inp.value.replace(/\D/g, ''); // digits only
                let formatted = '';
                if (raw.length >= 1) formatted = raw.substring(0, 2);
                if (raw.length >= 3) formatted += '/' + raw.substring(2, 4);
                if (raw.length >= 5) formatted += '/' + raw.substring(4, 8);
                inp.value = formatted;
            });

            // Parse dd/mm/yyyy → YYYY-MM-DD for storage
            function parseDisplayToISO(display) {
                const parts = display.trim().split('/');
                if (parts.length !== 3) return '';
                const [dd, mm, yyyy] = parts;
                if (dd.length !== 2 || mm.length !== 2 || yyyy.length !== 4) return '';
                const d = parseInt(dd), m = parseInt(mm), y = parseInt(yyyy);
                if (isNaN(d) || isNaN(m) || isNaN(y)) return '';
                if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1900 || y > 2100) return '';
                return `${y}-${mm}-${dd}`;
            }

            const saveDateEdit = async () => {
                const display = inp.value.trim();
                const val = display ? parseDisplayToISO(display) : ''; // YYYY-MM-DD or ""
                let displayText = '';
                if (val) {
                    displayText = display; // already in dd/mm/yyyy
                    labelEl.innerHTML = displayText;
                    labelEl.style.color = '#6b7280';
                    labelEl.style.fontStyle = '';
                } else if (!display) {
                    labelEl.innerHTML = '<span style="color:#d1d5db;font-style:italic;">Set date</span>';
                } else {
                    // Invalid input — restore previous
                    labelEl.innerHTML = prevHTML;
                    return;
                }
                // Save to Firestore
                if (!val && !currentISO) return; // nothing changed
                try {
                    setSyncStatus('Syncing...', 'yellow');
                    const weekDocRef = doc(db, getUserPlansCollectionPath(), monthId, 'weeks', weekId);
                    const weekSnap = await getDoc(weekDocRef);
                    if (weekSnap.exists()) {
                        const days = [...(weekSnap.data().days || [])];
                        if (days[dayIndex]) {
                            days[dayIndex] = { ...days[dayIndex], date: val };
                            await updateDoc(weekDocRef, { days });
                            if (activeWeeksDataCache && activeWeeksDataCache[weekId]) {
                                activeWeeksDataCache[weekId].days = days;
                            }
                        }
                    }
                    setSyncStatus('Synced', 'green');
                } catch(err) {
                    console.error('Error saving date:', err);
                    setSyncStatus('Error', 'red');
                }
            };
            inp.addEventListener('blur', () => {
                setTimeout(() => {
                    if (labelEl.querySelector('input')) {
                        saveDateEdit();
                    }
                }, 200);
            });
            inp.addEventListener('keydown', ev => {
                if (ev.key === 'Enter') { ev.preventDefault(); inp.blur(); }
                if (ev.key === 'Escape') { labelEl.innerHTML = prevHTML; }
            });
        }

        document.addEventListener('dblclick', function(e) {
            // Handle day-date-label double-click to edit
            const dateLabel = e.target.closest('.day-date-label');
            if (dateLabel) { e.preventDefault(); e.stopPropagation(); openDayDateEdit(dateLabel); return; }

            const widget = e.target.closest('.timer-widget');
            if (!widget) return;
            if (e.target.closest('button')) return;

            const totalEl = e.target.closest('.timer-total[data-role="total"]');
            if (totalEl) {
                enterTimerTotalEditMode(totalEl, widget);
                return;
            }

            // Don't open fullscreen if a total edit is currently active in this widget
            if (widget.querySelector('.timer-edit-wrap')) return;

            openFullscreenTimerModal(widget);
        });

        // --- TOTAL TIME INLINE EDIT ---
        function enterTimerTotalEditMode(totalEl, widget) {
            // Already editing
            if (totalEl.querySelector('.timer-edit-wrap')) return;

            const currentText = totalEl.textContent.trim(); // HH:MM:SS
            const parts = currentText.split(':');
            const h = parts[0] || '00';
            const m = parts[1] || '00';
            const s = parts[2] || '00';

            totalEl.classList.add('editing');
            totalEl.dataset.originalText = currentText;
            totalEl.innerHTML = `<span class="timer-edit-wrap">` +
                `<input type="number" class="timer-edit-input" data-unit="h" min="0" max="99" value="${parseInt(h, 10)}">` +
                `<span class="timer-edit-colon">:</span>` +
                `<input type="number" class="timer-edit-input" data-unit="m" min="0" max="59" value="${parseInt(m, 10)}">` +
                `<span class="timer-edit-colon">:</span>` +
                `<input type="number" class="timer-edit-input" data-unit="s" min="0" max="59" value="${parseInt(s, 10)}">` +
                `</span>`;

            const inputs = totalEl.querySelectorAll('.timer-edit-input');

            // Pad to 2 digits on blur of each field, and auto-advance when 2 digits typed
            inputs.forEach((inp, idx) => {
                inp.addEventListener('input', () => {
                    let v = inp.value.replace(/\D/g, '').slice(0, 2);
                    inp.value = v;
                    if (v.length === 2 && idx < inputs.length - 1) {
                        inputs[idx + 1].focus();
                        inputs[idx + 1].select();
                    }
                });
                inp.addEventListener('keydown', (ev) => {
                    if (ev.key === 'Enter') {
                        ev.preventDefault();
                        finishTimerTotalEdit(totalEl, widget, true);
                    } else if (ev.key === 'Escape') {
                        ev.preventDefault();
                        finishTimerTotalEdit(totalEl, widget, false);
                    }
                });
                inp.addEventListener('click', (ev) => ev.stopPropagation());
                inp.addEventListener('dblclick', (ev) => ev.stopPropagation());
            });

            // Save when focus leaves the whole edit group (click outside)
            totalEl.addEventListener('focusout', (ev) => {
                // If focus moved to another input within the same edit group, do nothing
                if (totalEl.contains(ev.relatedTarget)) return;
                setTimeout(() => finishTimerTotalEdit(totalEl, widget, true), 0);
            });

            inputs[0].focus();
            inputs[0].select();
        }

        function finishTimerTotalEdit(totalEl, widget, shouldSave) {
            if (!totalEl.classList.contains('editing')) return; // already finished
            const inputs = totalEl.querySelectorAll('.timer-edit-input');
            if (!inputs.length) return;

            let newTotalSeconds = null;
            if (shouldSave) {
                const h = parseInt(inputs[0].value || '0', 10) || 0;
                const m = Math.min(59, parseInt(inputs[1].value || '0', 10) || 0);
                const s = Math.min(59, parseInt(inputs[2].value || '0', 10) || 0);
                newTotalSeconds = (h * 3600) + (m * 60) + s;
            }

            totalEl.classList.remove('editing');

            const monthId = widget.dataset.monthId;
            const weekId = widget.dataset.weekId;
            const dayIndex = parseInt(widget.dataset.dayIndex);
            const rowIndex = widget.dataset.timerScope === 'row' ? parseInt(widget.dataset.rowIndex) : null;

            if (newTotalSeconds === null) {
                // Cancelled - restore display via tick
                totalEl.textContent = totalEl.dataset.originalText || '00:00:00';
                delete totalEl.dataset.originalText;
                return;
            }

            delete totalEl.dataset.originalText;
            totalEl.textContent = formatTimerHMS(newTotalSeconds);
            updateTimerTotal(monthId, weekId, dayIndex, rowIndex, newTotalSeconds);
        }

        // Persist an edited "Total" value.
        // For a row, sets row.timer.totalSeconds directly.
        // For the day's overall total (sum of all row totals + day main timer total),
        // the difference is applied to dayTimer.totalSeconds so the new sum matches the entered value.
        async function updateTimerTotal(monthId, weekId, dayIndex, rowIndex, newTotalSeconds) {
            try {
                const weekDocRef = doc(db, getUserPlansCollectionPath(), monthId, 'weeks', weekId);

                let daysArray;
                if (activeWeeksDataCache && activeWeeksDataCache[weekId] && activeWeeksDataCache[weekId].days) {
                    daysArray = JSON.parse(JSON.stringify(activeWeeksDataCache[weekId].days));
                } else {
                    const weekDocSnap = await getDoc(weekDocRef);
                    if (!weekDocSnap.exists()) throw new Error("Week document not found.");
                    daysArray = weekDocSnap.data().days || [];
                }

                const dayData = daysArray[dayIndex];
                if (!dayData) throw new Error("Day data not found.");

                if (rowIndex === null || rowIndex === undefined) {
                    // Editing the day's overall "Total Today" widget.
                    if (!dayData.dayTimer) dayData.dayTimer = getDefaultTimerObj();
                    const dayTimer = dayData.dayTimer;
                    if (typeof dayTimer.sessionSeconds !== 'number') dayTimer.sessionSeconds = dayTimer.totalSeconds || 0;

                    // Current grand total = day timer total + sum of all row totals (live values)
                    let rowsTotal = 0;
                    (dayData.rows || []).forEach(row => {
                        if (!row.timer) row.timer = getDefaultTimerObj();
                        rowsTotal += getTimerLiveValues(row.timer).total;
                    });

                    const currentDayTimerTotal = getTimerLiveValues(dayTimer).total;
                    const currentGrandTotal = currentDayTimerTotal + rowsTotal;
                    const diff = newTotalSeconds - currentGrandTotal;

                    let newDayTimerTotal = currentDayTimerTotal + diff;
                    if (newDayTimerTotal < 0) newDayTimerTotal = 0;

                    dayTimer.totalSeconds = newDayTimerTotal;
                    // If currently running, keep startedAt as-is; totalSeconds is the accumulated baseline
                    // and getTimerLiveValues will continue to add elapsed time on top of it.
                } else {
                    if (!dayData.rows[rowIndex].timer) dayData.rows[rowIndex].timer = getDefaultTimerObj();
                    const timerObj = dayData.rows[rowIndex].timer;
                    if (typeof timerObj.sessionSeconds !== 'number') timerObj.sessionSeconds = timerObj.totalSeconds || 0;
                    timerObj.totalSeconds = Math.max(0, newTotalSeconds);
                }

                // Update cache
                if (activeWeeksDataCache && activeWeeksDataCache[weekId]) {
                    activeWeeksDataCache[weekId].days = daysArray;
                }

                tickAllTimers();
                tickFullscreenTimer();

                await updateDoc(weekDocRef, { days: daysArray });
            } catch (error) {
                console.error("Error updating timer total:", error);
                showCustomAlert("Error updating total time.", "error");
                tickAllTimers();
            }
        }

        function openFullscreenTimerModal(widget) {
            const monthId = widget.dataset.monthId;
            const weekId = widget.dataset.weekId;
            const dayIndex = parseInt(widget.dataset.dayIndex);
            const dayData = getDaySectionTimerObjects(monthId, weekId, dayIndex);
            if (!dayData) return;

            let subjectText = '';
            let topicText = '';

            if (widget.dataset.timerScope === 'row') {
                const rowIndex = parseInt(widget.dataset.rowIndex);
                const rowData = dayData.rows?.[rowIndex];
                if (!rowData) return;
                subjectText = rowData.subject || '-';
                if (rowData.subject?.toLowerCase() === 'vocabulary') {
                    topicText = `${(rowData.vocabData || []).length} words`;
                } else {
                    topicText = rowData.topic || '-';
                }
            } else {
                subjectText = `Day ${dayData.dayNumber}`;
                topicText = 'Overall Study Timer';
            }

            const modal = document.getElementById('fullscreen-timer-modal');
            modal.dataset.monthId = monthId;
            modal.dataset.weekId = weekId;
            modal.dataset.dayIndex = dayIndex;
            modal.dataset.timerScope = widget.dataset.timerScope;
            if (widget.dataset.timerScope === 'row') {
                modal.dataset.rowIndex = widget.dataset.rowIndex;
            } else {
                delete modal.dataset.rowIndex;
            }

            document.getElementById('fullscreen-timer-subject').textContent = subjectText;
            document.getElementById('fullscreen-timer-topic').textContent = topicText;

            modal.style.display = 'flex';
            tickFullscreenTimer();
            if (typeof warmMiniPipVideo === 'function') warmMiniPipVideo();
        }

        function tickFullscreenTimer() {
            const modal = document.getElementById('fullscreen-timer-modal');
            if (!modal || modal.style.display !== 'flex') return;

            const monthId = modal.dataset.monthId;
            const weekId = modal.dataset.weekId;
            const dayIndex = parseInt(modal.dataset.dayIndex);
            const dayData = getDaySectionTimerObjects(monthId, weekId, dayIndex);
            if (!dayData) return;

            let timerObj;
            if (modal.dataset.timerScope === 'row') {
                timerObj = dayData.rows?.[parseInt(modal.dataset.rowIndex)]?.timer || getDefaultTimerObj();
            } else {
                timerObj = dayData.dayTimer || getDefaultTimerObj();
            }

            // In full screen mode, total time always shows the Day total study time (sum of all subject rows + day main timer)
            let totalToShow = getTimerLiveValues(dayData.dayTimer || getDefaultTimerObj()).total;
            (dayData.rows || []).forEach(row => {
                if (row && row.timer) {
                    totalToShow += getTimerLiveValues(row.timer).total;
                }
            });

            const { session } = getTimerLiveValues(timerObj);
            document.getElementById('fullscreen-timer-session').textContent = formatTimerHMS(session);
            document.getElementById('fullscreen-timer-total').textContent = formatTimerHMS(totalToShow);

            const playPauseIcon = document.getElementById('fullscreen-timer-startpause-icon');
            if (playPauseIcon) playPauseIcon.className = timerObj.isRunning ? 'fas fa-pause' : 'fas fa-play';
            modal.classList.toggle('timer-running', !!timerObj.isRunning);
        }

        document.getElementById('fullscreen-timer-startpause-btn')?.addEventListener('click', () => {
            const modal = document.getElementById('fullscreen-timer-modal');
            const rowIndex = modal.dataset.timerScope === 'row' ? parseInt(modal.dataset.rowIndex) : null;
            updateTimerState(modal.dataset.monthId, modal.dataset.weekId, parseInt(modal.dataset.dayIndex), rowIndex, 'startpause')
                .then(tickFullscreenTimer);
        });

        document.getElementById('fullscreen-timer-end-btn')?.addEventListener('click', () => {
            const modal = document.getElementById('fullscreen-timer-modal');
            const rowIndex = modal.dataset.timerScope === 'row' ? parseInt(modal.dataset.rowIndex) : null;
            updateTimerState(modal.dataset.monthId, modal.dataset.weekId, parseInt(modal.dataset.dayIndex), rowIndex, 'end')
                .then(tickFullscreenTimer);
        });

        document.getElementById('fullscreen-timer-close-btn')?.addEventListener('click', () => {
            document.getElementById('fullscreen-timer-modal').style.display = 'none';
        });

        // ── Mini Window (Document PiP on top-level, Canvas Video PiP in iframe/fallback, + Inline Mini) ──
        let miniPipWindow = null; // holds the Document PiP window if open
        let miniPipCanvas = null;
        let miniPipVideo = null;
        let miniPipStream = null;
        let isVideoPipProgrammaticSync = false;
        let videoPipPausedFrameTimeout = null;

        function getTopSameOriginWindow() {
            let win = window;
            try {
                while (win.parent && win.parent !== win) {
                    if (win.parent.location.origin !== window.location.origin) break;
                    win = win.parent;
                }
            } catch (_) {}
            return win;
        }

        function showPipNotice(message) {
            const existing = document.getElementById('cc-pip-notice-toast');
            if (existing) existing.remove();
            const toast = document.createElement('div');
            toast.id = 'cc-pip-notice-toast';
            toast.style.cssText = 'position:fixed;bottom:24px;left:50%;transform:translateX(-50%);background:#1e1b4b;color:#f8fafc;border:1px solid rgba(165,180,252,0.35);padding:10px 16px;border-radius:10px;font-size:0.8rem;font-weight:500;box-shadow:0 10px 28px rgba(0,0,0,0.45);z-index:100002;max-width:90vw;text-align:center;';
            toast.textContent = message;
            document.body.appendChild(toast);
            setTimeout(() => toast.remove(), 4200);
        }

        function getActiveMiniTimerSnapshot() {
            const fsModal = document.getElementById('fullscreen-timer-modal');
            if (!fsModal) return null;
            const monthId = fsModal.dataset.monthId;
            const weekId = fsModal.dataset.weekId;
            const dayIndex = parseInt(fsModal.dataset.dayIndex, 10);
            if (!monthId || !weekId || Number.isNaN(dayIndex)) return null;

            const dayData = getDaySectionTimerObjects(monthId, weekId, dayIndex);
            if (!dayData) return null;

            const isRow = fsModal.dataset.timerScope === 'row';
            const rowIndex = isRow ? parseInt(fsModal.dataset.rowIndex, 10) : null;
            const timerObj = isRow
                ? (dayData.rows?.[rowIndex]?.timer || getDefaultTimerObj())
                : (dayData.dayTimer || getDefaultTimerObj());

            let totalToShow = getTimerLiveValues(dayData.dayTimer || getDefaultTimerObj()).total;
            (dayData.rows || []).forEach(row => {
                if (row && row.timer) totalToShow += getTimerLiveValues(row.timer).total;
            });

            const { session } = getTimerLiveValues(timerObj);
            const subject = (document.getElementById('fullscreen-timer-subject')?.textContent || '').trim() || `Day ${dayData.dayNumber || ''}`;

            return {
                monthId,
                weekId,
                dayIndex,
                rowIndex,
                timerObj,
                isRunning: !!timerObj.isRunning,
                sessionSeconds: session,
                totalSeconds: totalToShow,
                subject
            };
        }

        function isVideoPipActive() {
            return Boolean(miniPipVideo && document.pictureInPictureElement === miniPipVideo);
        }

        function drawMiniPipCanvas(snap) {
            if (!miniPipCanvas || !snap) return;
            const ctx = miniPipCanvas.getContext('2d');
            if (!ctx) return;
            const w = miniPipCanvas.width;
            const h = miniPipCanvas.height;

            const bg = ctx.createLinearGradient(0, 0, w, h);
            bg.addColorStop(0, '#1a1a2e');
            bg.addColorStop(1, '#16213e');
            ctx.fillStyle = bg;
            ctx.fillRect(0, 0, w, h);

            // Top bar
            ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
            ctx.fillRect(0, 0, w, 40);
            ctx.fillStyle = 'rgba(255, 255, 255, 0.09)';
            ctx.fillRect(0, 40, w, 1);

            ctx.font = '600 13px system-ui, -apple-system, sans-serif';
            ctx.fillStyle = '#9ca3af';
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            ctx.fillText('STUDY TIMER', 16, 21);

            // Status pill on right of header
            const statusText = snap.isRunning ? '● RUNNING' : '❚❚ PAUSED';
            ctx.font = '700 12px system-ui, -apple-system, sans-serif';
            ctx.fillStyle = snap.isRunning ? '#34d399' : '#fbbf24';
            ctx.textAlign = 'right';
            ctx.fillText(statusText, w - 16, 21);

            // Subject line
            ctx.font = '600 17px system-ui, -apple-system, sans-serif';
            ctx.fillStyle = '#cbd5e1';
            ctx.textAlign = 'center';
            let subj = snap.subject || 'Study Timer';
            while (subj.length > 3 && ctx.measureText(subj).width > w - 36) {
                subj = subj.slice(0, -4).trimEnd() + '...';
            }
            ctx.fillText(subj, w / 2, 74);

            // Main Session Timer
            ctx.font = '800 54px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
            ctx.fillStyle = '#ffffff';
            ctx.fillText(formatTimerHMS(snap.sessionSeconds), w / 2, 134);

            // Day Total
            ctx.font = '700 19px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
            ctx.fillStyle = '#34d399';
            ctx.fillText(`Total ${formatTimerHMS(snap.totalSeconds)}`, w / 2, 186);

            // Hint footer
            ctx.font = '500 12px system-ui, -apple-system, sans-serif';
            ctx.fillStyle = '#64748b';
            ctx.fillText('Floating PiP — Use Play/Pause button below', w / 2, 226);
        }

        function setMiniTimerRunningState(shouldRun) {
            const snap = getActiveMiniTimerSnapshot();
            if (!snap) return;
            if (Boolean(snap.isRunning) === Boolean(shouldRun)) return;
            updateTimerState(snap.monthId, snap.weekId, snap.dayIndex, snap.rowIndex, 'startpause');
        }

        function syncVideoPipPlaybackState(isRunning) {
            if (!miniPipVideo || !isVideoPipActive()) return;
            clearTimeout(videoPipPausedFrameTimeout);

            if (isRunning) {
                if (miniPipVideo.paused) {
                    isVideoPipProgrammaticSync = true;
                    miniPipVideo.play().catch(() => {}).finally(() => {
                        setTimeout(() => { isVideoPipProgrammaticSync = false; }, 120);
                    });
                }
            } else {
                // Briefly ensure one rendered frame with PAUSED badge, then pause <video> so OS PiP button shows Play
                isVideoPipProgrammaticSync = true;
                const doPause = () => {
                    isVideoPipProgrammaticSync = true;
                    try { miniPipVideo.pause(); } catch (_) {}
                    setTimeout(() => { isVideoPipProgrammaticSync = false; }, 120);
                };
                if (miniPipVideo.paused) {
                    miniPipVideo.play().then(() => {
                        videoPipPausedFrameTimeout = setTimeout(doPause, 140);
                    }).catch(doPause);
                } else {
                    videoPipPausedFrameTimeout = setTimeout(doPause, 140);
                }
            }
        }

        function syncVideoPipMediaSession(snap) {
            if (!('mediaSession' in navigator) || !snap) return;
            try {
                if (typeof MediaMetadata !== 'undefined') {
                    navigator.mediaSession.metadata = new MediaMetadata({
                        title: `${snap.subject} — ${formatTimerHMS(snap.sessionSeconds)}`,
                        artist: 'ClassCaddy Study Timer',
                        album: `Day Total ${formatTimerHMS(snap.totalSeconds)}`
                    });
                }
                navigator.mediaSession.playbackState = snap.isRunning ? 'playing' : 'paused';
            } catch (_) {}
        }

        function canUseVideoPip() {
            return Boolean(
                document.pictureInPictureEnabled &&
                typeof HTMLVideoElement !== 'undefined' &&
                typeof HTMLVideoElement.prototype.requestPictureInPicture === 'function' &&
                typeof HTMLCanvasElement !== 'undefined' &&
                typeof HTMLCanvasElement.prototype.captureStream === 'function'
            );
        }

        function warmMiniPipVideo() {
            if (!canUseVideoPip()) return null;
            if (!miniPipCanvas) {
                miniPipCanvas = document.createElement('canvas');
                miniPipCanvas.width = 420;
                miniPipCanvas.height = 250;
            }
            if (!miniPipVideo) {
                miniPipVideo = document.createElement('video');
                miniPipVideo.id = 'mini-pip-video';
                miniPipVideo.muted = true;
                miniPipVideo.playsInline = true;
                miniPipVideo.autoplay = true;
                miniPipVideo.style.cssText = 'position:fixed;bottom:0;right:0;width:2px;height:2px;opacity:0.001;pointer-events:none;z-index:-1;';
                document.body.appendChild(miniPipVideo);

                miniPipVideo.addEventListener('play', () => {
                    if (isVideoPipProgrammaticSync || !isVideoPipActive()) return;
                    setMiniTimerRunningState(true);
                });
                miniPipVideo.addEventListener('pause', () => {
                    if (isVideoPipProgrammaticSync || !isVideoPipActive()) return;
                    setMiniTimerRunningState(false);
                    const snap = getActiveMiniTimerSnapshot();
                    if (snap) {
                        drawMiniPipCanvas({ ...snap, isRunning: false });
                        syncVideoPipPlaybackState(false);
                    }
                });
                miniPipVideo.addEventListener('leavepictureinpicture', () => {
                    clearTimeout(videoPipPausedFrameTimeout);
                    isVideoPipProgrammaticSync = false;
                });

                if ('mediaSession' in navigator) {
                    try {
                        navigator.mediaSession.setActionHandler('play', () => {
                            setMiniTimerRunningState(true);
                            if (isVideoPipActive()) syncVideoPipPlaybackState(true);
                        });
                        navigator.mediaSession.setActionHandler('pause', () => {
                            setMiniTimerRunningState(false);
                            if (isVideoPipActive()) syncVideoPipPlaybackState(false);
                        });
                        navigator.mediaSession.setActionHandler('stop', () => {
                            const snap = getActiveMiniTimerSnapshot();
                            if (snap) updateTimerState(snap.monthId, snap.weekId, snap.dayIndex, snap.rowIndex, 'end');
                            if (isVideoPipActive()) syncVideoPipPlaybackState(false);
                        });
                    } catch (_) {}
                }
            }

            const snap = getActiveMiniTimerSnapshot();
            if (snap) drawMiniPipCanvas(snap);

            if (!miniPipStream) {
                miniPipStream = miniPipCanvas.captureStream(2);
                miniPipVideo.srcObject = miniPipStream;
            }
            if (!isVideoPipActive() && miniPipVideo.paused) {
                isVideoPipProgrammaticSync = true;
                miniPipVideo.play().catch(() => {}).finally(() => {
                    setTimeout(() => { isVideoPipProgrammaticSync = false; }, 120);
                });
            }
            return miniPipVideo;
        }

        function syncMiniTimerDisplay() {
            const miniModal = document.getElementById('mini-timer-modal');
            const pip = miniPipWindow;
            const pipAlive = Boolean(pip && !pip.closed);
            if (pip && pip.closed) miniPipWindow = null;

            const videoPipOn = isVideoPipActive();
            const inlineVisible = Boolean(miniModal && miniModal.style.display !== 'none');
            if (!pipAlive && !videoPipOn && !inlineVisible) return;

            const snap = getActiveMiniTimerSnapshot();
            if (!snap) return;

            if (pipAlive) {
                try {
                    const pDoc = pip.document;
                    const sessionEl = pDoc.getElementById('mini-timer-session');
                    const totalEl   = pDoc.getElementById('mini-timer-total');
                    const subjectEl = pDoc.getElementById('mini-timer-subject');
                    const playBtn   = pDoc.getElementById('mini-timer-startpause-btn');
                    if (sessionEl) sessionEl.textContent = formatTimerHMS(snap.sessionSeconds);
                    if (totalEl)   totalEl.textContent   = formatTimerHMS(snap.totalSeconds);
                    if (subjectEl) subjectEl.textContent = snap.subject;
                    if (playBtn)   playBtn.dataset.running = snap.isRunning ? 'true' : 'false';
                } catch (_) {
                    miniPipWindow = null;
                }
            }

            if (inlineVisible) {
                const sessionEl = document.getElementById('mini-timer-session');
                const totalEl   = document.getElementById('mini-timer-total');
                const subjectEl = document.getElementById('mini-timer-subject');
                const iconEl    = document.getElementById('mini-timer-startpause-icon');
                if (sessionEl) sessionEl.textContent = formatTimerHMS(snap.sessionSeconds);
                if (totalEl)   totalEl.textContent   = formatTimerHMS(snap.totalSeconds);
                if (subjectEl) subjectEl.textContent = snap.subject;
                if (iconEl)    iconEl.className = snap.isRunning ? 'fas fa-pause' : 'fas fa-play';
            }

            if (videoPipOn) {
                drawMiniPipCanvas(snap);
                syncVideoPipMediaSession(snap);
                if (snap.isRunning && miniPipVideo.paused) {
                    syncVideoPipPlaybackState(true);
                } else if (!snap.isRunning && !miniPipVideo.paused && !isVideoPipProgrammaticSync) {
                    syncVideoPipPlaybackState(false);
                }
            }
        }
        setInterval(syncMiniTimerDisplay, 1000);

        function buildPipHTML() {
            return `
                <style>
                    *{box-sizing:border-box;margin:0;padding:0;}
                    html,body{width:100%;height:100%;overflow:hidden;}
                    ${getSelfHostedPrintFontsCss()}
                    body{background:linear-gradient(135deg,#1a1a2e,#16213e);color:#fff;font-family:'Inter','Kalpurush',system-ui,sans-serif;display:flex;flex-direction:column;}
                    .titlebar{display:flex;align-items:center;justify-content:space-between;padding:6px 10px;background:rgba(255,255,255,0.07);border-bottom:1px solid rgba(255,255,255,0.08);user-select:none;}
                    .titlebar-label{font-size:0.65rem;font-weight:700;color:#9ca3af;letter-spacing:0.06em;text-transform:uppercase;}
                    .titlebar-actions{display:flex;gap:6px;align-items:center;}
                    .tbtn{width:20px;height:20px;border-radius:50%;border:none;cursor:pointer;display:flex;align-items:center;justify-content:center;padding:0;transition:transform 0.12s ease,filter 0.12s ease;}
                    .tbtn:hover{transform:scale(1.08);filter:brightness(1.08);}
                    .tbtn-pin{background:rgba(251,191,36,0.9);color:#78350f;}
                    .tbtn-max{background:rgba(52,211,153,0.9);color:#065f46;}
                    .tbtn-close{background:rgba(239,68,68,0.9);color:#fff;}
                    .body{flex:1;display:flex;flex-direction:column;justify-content:center;padding:10px 12px 12px;text-align:center;}
                    #mini-timer-subject{font-size:0.75rem;color:#cbd5e1;margin-bottom:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
                    #mini-timer-session{font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:2.1rem;font-weight:800;letter-spacing:0.04em;line-height:1.1;}
                    #mini-timer-total{font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:0.85rem;color:#34d399;margin-top:4px;}
                    .btns{display:flex;gap:10px;justify-content:center;margin-top:12px;}
                    .play-btn,.stop-btn{width:38px;height:38px;border-radius:50%;border:none;color:#fff;cursor:pointer;display:flex;align-items:center;justify-content:center;transition:transform 0.12s ease,filter 0.12s ease;}
                    .play-btn:hover,.stop-btn:hover{transform:scale(1.06);filter:brightness(1.08);}
                    .play-btn{background:#10b981;}
                    .stop-btn{background:#ef4444;}
                    .play-btn .icon-pause{display:none;}
                    .play-btn[data-running="true"] .icon-play{display:none;}
                    .play-btn[data-running="true"] .icon-pause{display:block;}
                </style>
                <div class="titlebar">
                    <span class="titlebar-label">Timer</span>
                    <div class="titlebar-actions">
                        <button class="tbtn tbtn-pin" id="mini-timer-pin-btn" title="Dock inside page" aria-label="Dock inside page">
                            <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor"><path d="M16 12V4h1V2H7v2h1v8l-2 2v2h5.2v6h1.6v-6H18v-2l-2-2z"/></svg>
                        </button>
                        <button class="tbtn tbtn-max" id="mini-timer-maximize-btn" title="Maximize" aria-label="Maximize">
                            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>
                        </button>
                        <button class="tbtn tbtn-close" id="mini-timer-close-btn" title="Close" aria-label="Close">
                            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                        </button>
                    </div>
                </div>
                <div class="body">
                    <div id="mini-timer-subject"></div>
                    <div id="mini-timer-session">00:00:00</div>
                    <div id="mini-timer-total">00:00:00</div>
                    <div class="btns">
                        <button class="play-btn" id="mini-timer-startpause-btn" data-running="false" title="Start / Pause" aria-label="Start or Pause">
                            <svg class="icon-play" width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg>
                            <svg class="icon-pause" width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>
                        </button>
                        <button class="stop-btn" id="mini-timer-end-btn" title="Reset Session" aria-label="Stop and Reset">
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><rect x="5" y="5" width="14" height="14" rx="2"/></svg>
                        </button>
                    </div>
                </div>`;
        }

        function wireMiniButtons(doc, closeFn, maximizeFn, pinFn) {
            const fsModal = document.getElementById('fullscreen-timer-modal');
            const bindAction = (id, handler) => {
                const el = doc.getElementById(id);
                if (!el) return;
                // Stop titlebar drag handlers from capturing pointer events on buttons
                el.addEventListener('mousedown', (e) => e.stopPropagation());
                el.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });
                el.addEventListener('click', (e) => {
                    e.stopPropagation();
                    handler(e);
                });
            };

            bindAction('mini-timer-startpause-btn', () => {
                const rowIndex = fsModal?.dataset.timerScope === 'row' ? parseInt(fsModal.dataset.rowIndex, 10) : null;
                if (!fsModal?.dataset.monthId) return;
                updateTimerState(fsModal.dataset.monthId, fsModal.dataset.weekId, parseInt(fsModal.dataset.dayIndex, 10), rowIndex, 'startpause')
                    .then(() => { tickFullscreenTimer(); syncMiniTimerDisplay(); });
            });
            bindAction('mini-timer-end-btn', () => {
                const rowIndex = fsModal?.dataset.timerScope === 'row' ? parseInt(fsModal.dataset.rowIndex, 10) : null;
                if (!fsModal?.dataset.monthId) return;
                updateTimerState(fsModal.dataset.monthId, fsModal.dataset.weekId, parseInt(fsModal.dataset.dayIndex, 10), rowIndex, 'end')
                    .then(() => { tickFullscreenTimer(); syncMiniTimerDisplay(); });
            });
            if (typeof closeFn === 'function') bindAction('mini-timer-close-btn', closeFn);
            if (typeof maximizeFn === 'function') bindAction('mini-timer-maximize-btn', maximizeFn);
            if (typeof pinFn === 'function') bindAction('mini-timer-pin-btn', pinFn);
        }

        async function closeActivePipWindows({ keepInline = false } = {}) {
            if (miniPipWindow && !miniPipWindow.closed) {
                try { miniPipWindow.close(); } catch (_) {}
            }
            miniPipWindow = null;

            if (document.pictureInPictureElement) {
                try { await document.exitPictureInPicture(); } catch (_) {}
            }
            if (!keepInline) {
                const mini = document.getElementById('mini-timer-modal');
                if (mini) mini.style.display = 'none';
            }
        }

        async function openVideoPip() {
            if (!canUseVideoPip()) return false;
            const video = warmMiniPipVideo();
            if (!video) return false;

            const snap = getActiveMiniTimerSnapshot();
            if (snap) drawMiniPipCanvas(snap);

            try {
                if (video.paused || video.readyState < 1) {
                    isVideoPipProgrammaticSync = true;
                    await video.play();
                    if (video.readyState < 1) {
                        await new Promise((resolve) => {
                            const timer = setTimeout(resolve, 1500);
                            video.addEventListener('loadedmetadata', () => {
                                clearTimeout(timer);
                                resolve();
                            }, { once: true });
                        });
                    }
                    isVideoPipProgrammaticSync = false;
                }

                await video.requestPictureInPicture();
                if (snap) {
                    drawMiniPipCanvas(snap);
                    syncVideoPipMediaSession(snap);
                    if (!snap.isRunning) {
                        syncVideoPipPlaybackState(false);
                    }
                }
                return true;
            } catch (err) {
                isVideoPipProgrammaticSync = false;
                console.warn('Video PiP failed:', err);
                return false;
            }
        }

        async function openMiniWindow(options = {}) {
            const fsModal = document.getElementById('fullscreen-timer-modal');
            const mini = document.getElementById('mini-timer-modal');
            const pipHostWin = getTopSameOriginWindow();
            const isTrueTopWindow = (pipHostWin === pipHostWin.top);
            const canDocPip = isTrueTopWindow && ('documentPictureInPicture' in pipHostWin);

            if (!options.forceInline) {
                // Tier 1: True OS-level Document Picture-in-Picture (when top window is same-origin)
                if (canDocPip) {
                    try {
                        if (miniPipWindow && !miniPipWindow.closed) {
                            try { miniPipWindow.close(); } catch (_) {}
                        }
                        if (document.pictureInPictureElement) {
                            document.exitPictureInPicture().catch(() => {});
                        }
                        miniPipWindow = await pipHostWin.documentPictureInPicture.requestWindow({
                            width: 240,
                            height: 225,
                            disallowReturnToOpener: false,
                        });

                        miniPipWindow.document.body.innerHTML = buildPipHTML();
                        syncMiniTimerDisplay();

                        wireMiniButtons(
                            miniPipWindow.document,
                            () => {
                                if (miniPipWindow && !miniPipWindow.closed) miniPipWindow.close();
                                miniPipWindow = null;
                            },
                            () => {
                                if (miniPipWindow && !miniPipWindow.closed) miniPipWindow.close();
                                miniPipWindow = null;
                                try { pipHostWin.focus(); window.focus(); } catch (_) {}
                                fsModal.style.display = 'flex';
                                tickFullscreenTimer();
                            },
                            () => {
                                if (miniPipWindow && !miniPipWindow.closed) miniPipWindow.close();
                                miniPipWindow = null;
                                openMiniWindow({ forceInline: true });
                            }
                        );

                        miniPipWindow.addEventListener('pagehide', () => { miniPipWindow = null; });
                        if (mini) mini.style.display = 'none';
                        fsModal.style.display = 'none';
                        return;
                    } catch (err) {
                        console.warn('Document PiP failed, trying Video PiP fallback:', err);
                        miniPipWindow = null;
                    }
                }

                // Tier 2: Canvas-to-Video Picture-in-Picture (works inside iframes & cross-origin preview + Safari/Edge/Chrome)
                const videoPipOpened = await openVideoPip();
                if (videoPipOpened) {
                    if (mini) mini.style.display = 'none';
                    fsModal.style.display = 'none';
                    return;
                }

                if (options.forcePopout) {
                    showPipNotice('Floating PiP above other apps is blocked in this embedded preview. Open the site directly in a browser tab.');
                }
            }

            // Tier 3: Draggable inline mini modal
            if (miniPipWindow && !miniPipWindow.closed) {
                try { miniPipWindow.close(); } catch (_) {}
                miniPipWindow = null;
            }
            if (document.pictureInPictureElement) {
                document.exitPictureInPicture().catch(() => {});
            }
            mini.style.display = 'block';
            fsModal.style.display = 'none';
            syncMiniTimerDisplay();
            makeDraggable(mini, document.getElementById('mini-timer-titlebar'));
        }

        const fsMiniBtn = document.getElementById('fullscreen-timer-mini-btn');
        fsMiniBtn?.addEventListener('pointerenter', () => warmMiniPipVideo());
        fsMiniBtn?.addEventListener('click', () => openMiniWindow());

        // Inline mini modal buttons (all 5: Play/Pause, Stop, Close, Maximize, Pin)
        const inlinePinBtn = document.getElementById('mini-timer-pin-btn');
        inlinePinBtn?.addEventListener('pointerenter', () => warmMiniPipVideo());
        wireMiniButtons(
            document,
            () => { document.getElementById('mini-timer-modal').style.display = 'none'; },
            () => {
                document.getElementById('mini-timer-modal').style.display = 'none';
                document.getElementById('fullscreen-timer-modal').style.display = 'flex';
                tickFullscreenTimer();
            },
            () => openMiniWindow({ forcePopout: true })
        );

        window.addEventListener('pagehide', () => {
            if (miniPipWindow && !miniPipWindow.closed) {
                try { miniPipWindow.close(); } catch (_) {}
            }
            miniPipWindow = null;
        });

        function makeDraggable(el, handle) {
            if (!el || !handle || handle.dataset.dragBound === 'true') return;
            handle.dataset.dragBound = 'true';

            let startX = 0, startY = 0, startLeft = 0, startTop = 0, draggingTouch = false;
            const clampPosition = (left, top) => {
                const maxLeft = Math.max(0, window.innerWidth - el.offsetWidth);
                const maxTop = Math.max(0, window.innerHeight - el.offsetHeight);
                return {
                    left: Math.min(Math.max(0, left), maxLeft),
                    top: Math.min(Math.max(0, top), maxTop)
                };
            };

            handle.addEventListener('mousedown', (e) => {
                if (e.target.closest('button')) return;
                e.preventDefault();
                const rect = el.getBoundingClientRect();
                startX = e.clientX; startY = e.clientY;
                startLeft = rect.left; startTop = rect.top;
                el.style.right = 'auto'; el.style.bottom = 'auto';
                el.style.left = startLeft + 'px'; el.style.top = startTop + 'px';
                function onMove(ev) {
                    const pos = clampPosition(startLeft + ev.clientX - startX, startTop + ev.clientY - startY);
                    el.style.left = pos.left + 'px';
                    el.style.top  = pos.top + 'px';
                }
                function onUp() {
                    document.removeEventListener('mousemove', onMove);
                    document.removeEventListener('mouseup', onUp);
                }
                document.addEventListener('mousemove', onMove);
                document.addEventListener('mouseup', onUp);
            });
            handle.addEventListener('touchstart', (e) => {
                if (e.target.closest('button')) { draggingTouch = false; return; }
                draggingTouch = true;
                const t = e.touches[0];
                const rect = el.getBoundingClientRect();
                startX = t.clientX; startY = t.clientY;
                startLeft = rect.left; startTop = rect.top;
                el.style.right = 'auto'; el.style.bottom = 'auto';
                el.style.left = startLeft + 'px'; el.style.top = startTop + 'px';
            }, { passive: true });
            handle.addEventListener('touchmove', (e) => {
                if (!draggingTouch) return;
                const t = e.touches[0];
                const pos = clampPosition(startLeft + t.clientX - startX, startTop + t.clientY - startY);
                el.style.left = pos.left + 'px';
                el.style.top  = pos.top + 'px';
            }, { passive: true });
            handle.addEventListener('touchend', () => { draggingTouch = false; }, { passive: true });
        }
        // ── End Mini Window ──────────────────────────────────────────────────────

        // Tick the fullscreen modal display every second too
        setInterval(tickFullscreenTimer, 1000);
        // --- END TIMER FEATURE: HELPERS ---


        // --- Event Listeners ---
		// --- START: WEEK SUMMARY FEATURE ---
        // Define these variables here so they are available to the function
        const weekSummaryModal = document.getElementById('week-summary-modal');
        const weekSummaryContent = document.getElementById('week-summary-content');

        async function openWeekSummaryModal(monthId, weekId) {
            weekSummaryModal.style.display = "block";
            
            const printBtn = document.getElementById('print-week-summary-btn');
            if (printBtn) {
                printBtn.dataset.monthId = monthId; 
                printBtn.dataset.weekId = weekId;   
            }

            weekSummaryContent.innerHTML = '<p class="text-center text-gray-500 italic py-10">Loading summary...</p>';
            
            try {
                const weekDocRef = doc(db, getUserPlansCollectionPath(), monthId, 'weeks', weekId);
                const weekDocSnap = await getDoc(weekDocRef);

                if (!weekDocSnap.exists() || !weekDocSnap.data().days || weekDocSnap.data().days.length === 0) {
                    weekSummaryContent.innerHTML = '<p class="text-center text-gray-500 italic py-10">No data found for this week.</p>';
                    return;
                }

                const daysData = weekDocSnap.data().days;
                
                const subjectsSet = new Set();
                daysData.forEach(day => {
                    day.rows?.forEach(row => {
                        // We still collect ALL subjects to generate headers, 
                        // even if some rows aren't checked yet.
                        if (row.subject && row.subject.toLowerCase() !== 'vocabulary') {
                            subjectsSet.add(row.subject);
                        }
                    });
                });
                
                const subjects = Array.from(subjectsSet).sort();

                let tableHtml = `
                    <div class="results-table-container">
                    <table class="w-full text-sm text-left text-gray-600 study-table">
                        <thead class="text-xs text-gray-700 uppercase bg-gray-50">
                            <tr>
                                <th class="px-4 py-3 border text-center bg-gray-100">Day</th>
                                ${subjects.map(sub => `<th class="px-4 py-3 border text-center bg-gray-100">${escapeHtml(sub)}</th>`).join('')}
                                <th class="px-4 py-3 border text-center bg-gray-100">Vocab</th> </tr>
                        </thead>
                        <tbody>
                `;

                daysData.forEach(day => {
                    tableHtml += `<tr class="hover:bg-gray-50 summary-row">`;
                    tableHtml += `<td class="px-4 py-3 border font-medium text-gray-900 whitespace-nowrap text-center">Day ${day.dayNumber}</td>`;
                    
                    subjects.forEach(subject => {
                        // --- MODIFIED FILTER LOGIC ---
                        // Only show topics if the row is CHECKED (completed)
                        const topics = day.rows
                            ?.filter(r => r.subject === subject && r.topic && r.completed) 
                            .map(r => r.topic) || [];
                            
                        const cellContent = createSummaryCellHtml(topics);
                        tableHtml += `<td class="px-4 py-3 border align-top summary-cell">${cellContent}</td>`;
                    });

                    let vocabCount = 0;
                    day.rows?.forEach(row => {
                        // EXCEPTION: Vocab count includes ALL rows (checked or unchecked)
                        if (row.subject && row.subject.toLowerCase() === 'vocabulary' && row.vocabData) {
                            vocabCount += row.vocabData.length;
                        }
                    });
                    tableHtml += `<td class="px-4 py-3 border align-middle text-center font-bold text-gray-700">${vocabCount}</td>`;

                    tableHtml += `</tr>`;
                });

                tableHtml += `</tbody></table></div>`;
                weekSummaryContent.innerHTML = tableHtml;
                updateSummaryButtons();

            } catch (error) {
                console.error("Error generating week summary:", error);
                weekSummaryContent.innerHTML = '<p class="text-center text-red-500 py-10">Could not load summary.</p>';
            }
        }
        // --- END: WEEK SUMMARY FEATURE ---
	
	// --- START: STUDY TIME REPORT FEATURE ---
        const studyTimeReportModal = document.getElementById('study-time-report-modal');
        const studyTimeReportContent = document.getElementById('study-time-report-content');

        async function openStudyTimeReportModal(monthId, weekId) {
            studyTimeReportModal.style.display = "block";

            const printBtn = document.getElementById('print-study-time-report-btn');
            if (printBtn) {
                printBtn.dataset.monthId = monthId;
                printBtn.dataset.weekId = weekId;
            }

            studyTimeReportContent.innerHTML = '<p class="text-center text-gray-500 italic py-10">Loading report...</p>';

            try {
                const weekDocRef = doc(db, getUserPlansCollectionPath(), monthId, 'weeks', weekId);
                const weekDocSnap = await getDoc(weekDocRef);

                if (!weekDocSnap.exists() || !weekDocSnap.data().days || weekDocSnap.data().days.length === 0) {
                    studyTimeReportContent.innerHTML = '<p class="text-center text-gray-500 italic py-10">No data found for this week.</p>';
                    return;
                }

                const daysData = weekDocSnap.data().days;

                // --- Aggregate Data ---
                const dayLabels = [];
                const dayDateLabels = [];
                const dayTotals = [];
                const subjectTotals = {};
                const subjectDaySeconds = {};
                const subjectDayTopics = {};
                let weekGrandTotal = 0;

                daysData.forEach((day, dayIdx) => {
                    let dayTotal = getTimerLiveValues(day.dayTimer).total;
                    (day.rows || []).forEach(row => {
                        const rowSeconds = getTimerLiveValues(row.timer).total;
                        dayTotal += rowSeconds;
                        if (rowSeconds > 0) {
                            const subjKey = row.subject || 'Other';
                            subjectTotals[subjKey] = (subjectTotals[subjKey] || 0) + rowSeconds;
                            if (!subjectDaySeconds[subjKey]) {
                                subjectDaySeconds[subjKey] = new Array(daysData.length).fill(0);
                            }
                            subjectDaySeconds[subjKey][dayIdx] += rowSeconds;
                            if (!subjectDayTopics[subjKey]) subjectDayTopics[subjKey] = new Array(daysData.length).fill('');
                            const topicName = row.topic || '';
                            if (topicName) {
                                subjectDayTopics[subjKey][dayIdx] = subjectDayTopics[subjKey][dayIdx]
                                    ? subjectDayTopics[subjKey][dayIdx] + ', ' + topicName
                                    : topicName;
                            }
                        }
                    });

                    // Read the saved date (YYYY-MM-DD) stored when the user clicked "Add Day"
                    let dateLabel = '';
                    if (day.date) {
                        try {
                            // Parse as local date to avoid UTC-offset shifting the day
                            const [y, m, d] = day.date.split('-').map(Number);
                            const dateObj = new Date(y, m - 1, d);
                            const dd=String(dateObj.getDate()).padStart(2,'0'); const mm=String(dateObj.getMonth()+1).padStart(2,'0'); dateLabel=`${dd}/${mm}`;
                        } catch(e) {}
                    }

                    dayLabels.push(`Day ${day.dayNumber}`);
                    dayDateLabels.push(dateLabel);
                    dayTotals.push(Math.round((dayTotal / 60) * 100) / 100);
                    weekGrandTotal += dayTotal;
                });

                const subjectLabels = Object.keys(subjectTotals);
                const subjectMinutes = subjectLabels.map(s => Math.round((subjectTotals[s] / 60) * 100) / 100);
                const numDays = daysData.length;
                const subjectColors = ['#10b981', '#0ea5e9', '#f59e0b', '#ef4444', '#a855f7', '#8b5cf6', '#06b6d4', '#ec4899', '#84cc16', '#f97316', '#14b8a6', '#6366f1'];

                // Build chart labels with dates
                const chartDayLabels = dayLabels.map((label, i) => dayDateLabels[i] ? `${label}\n(${dayDateLabels[i]})` : label);

                // --- Build HTML ---
                let html = `
                    <div class="mb-4 text-center">
                        <p class="text-sm text-gray-500">Total Study Time This Week</p>
                        <p class="text-3xl font-bold text-emerald-600">${formatTimerHMS(weekGrandTotal)}</p>
                    </div>
                    <div class="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
                        <div>
                            <h4 class="text-center font-semibold text-gray-700 mb-2">Daily Study Time (minutes)</h4>
                            <div style="width: 100%; height: 300px;">
                                <canvas id="study-time-daily-canvas"></canvas>
                            </div>
                        </div>
                        <div>
                            <h4 class="text-center font-semibold text-gray-700 mb-2">Study Time by Subject (minutes)</h4>
                            <div style="width: 100%; height: 300px;">
                                <canvas id="study-time-subject-canvas"></canvas>
                            </div>
                        </div>
                    </div>
                `;

                // --- Total Study Time Table: Subjects as rows, Days as columns ---
                if (subjectLabels.length > 0) {
                    const tableHeaderColors = ['#f0fdf4','#eff6ff','#fefce8','#fdf4ff','#fff7ed','#f0fdfa','#fff1f2','#f8fafc'];
                    const subjectRowColors = [
                        { bg: '#ecfdf5', border: '#6ee7b7', text: '#065f46', badge: '#10b981' },
                        { bg: '#eff6ff', border: '#93c5fd', text: '#1e3a8a', badge: '#3b82f6' },
                        { bg: '#fefce8', border: '#fde047', text: '#713f12', badge: '#eab308' },
                        { bg: '#fdf4ff', border: '#e879f9', text: '#701a75', badge: '#a855f7' },
                        { bg: '#fff7ed', border: '#fb923c', text: '#7c2d12', badge: '#f97316' },
                        { bg: '#f0fdfa', border: '#2dd4bf', text: '#134e4a', badge: '#14b8a6' },
                        { bg: '#fff1f2', border: '#fb7185', text: '#881337', badge: '#f43f5e' },
                        { bg: '#f8fafc', border: '#94a3b8', text: '#1e293b', badge: '#64748b' },
                    ];

                    html += `
                        <h4 class="text-center font-semibold text-gray-700 mb-3 mt-6" style="font-size:1.1rem;">📊 Total Study Time</h4>
                        <div class="results-table-container" style="border-radius:14px; box-shadow:0 4px 24px rgba(0,0,0,0.10); border:1.5px solid #e5e7eb; background:#fff; overflow: visible;">
                        <table class="w-full text-sm text-left text-gray-600 study-table" style="border-collapse:separate; border-spacing:0; border-radius:14px; table-layout:fixed;">
                            <colgroup>
                                <col style="width:10%;">
                                ${dayLabels.map(() => `<col style="width:${Math.floor(68/numDays)}%;">`).join('')}
                                <col style="width:11%;">
                                <col style="width:11%;">
                            </colgroup>
                            <thead class="sticky-report-header">
                                <tr class="report-table-header" style="background: linear-gradient(90deg,#10b981 0%,#0ea5e9 60%,#a855f7 100%); color:#fff;">
                                    <th class="px-2 py-3 border-b border-white/20 text-center" style="font-size:0.82rem; letter-spacing:0.03em;">Subject</th>
                    `;
                    dayLabels.forEach((label, i) => {
                        const dateStr = dayDateLabels[i] ? `<br><span style="font-size:0.72rem; font-weight:400; opacity:0.85;">(${dayDateLabels[i]})</span>` : '';
                        html += `<th class="px-2 py-3 border-b border-white/20 text-center" style="font-size:0.82rem; letter-spacing:0.03em;">${label}${dateStr}</th>`;
                    });
                    html += `<th class="px-2 py-3 border-b border-white/20 text-center" style="font-size:0.82rem; letter-spacing:0.03em;">Average</th>
                             <th class="px-2 py-3 border-b border-white/20 text-center" style="font-size:0.82rem; letter-spacing:0.03em;">Total</th>
                                </tr>
                            </thead>
                            <tbody>
                    `;

                    // One row per subject
                    subjectLabels.forEach((subj, sIdx) => {
                        const rc = subjectRowColors[sIdx % subjectRowColors.length];
                        html += `<tr style="background:${rc.bg};">
                            <td class="px-2 py-3 border-b border-gray-100 font-bold text-center" style="color:${rc.text}; border-left:4px solid ${rc.badge}; white-space:nowrap; font-size:0.78rem;">
                                <span style="display:inline-flex; align-items:center; gap:4px; flex-wrap:wrap; justify-content:center;">
                                    <span style="display:inline-block; width:8px; height:8px; border-radius:50%; background:${rc.badge}; flex-shrink:0;"></span>
                                    ${escapeHtml(subj)}
                                </span>
                            </td>`;
                        
                        let daysStudiedCount = 0; // NEW: Track actual days studied
                        
                        for (let d = 0; d < numDays; d++) {
                            const secs = (subjectDaySeconds[subj] && subjectDaySeconds[subj][d]) || 0;
                            if (secs > 0) daysStudiedCount++; // NEW: Increment if time > 0
                            
                            const topic = (subjectDayTopics[subj] && subjectDayTopics[subj][d]) || '';
                            const timeHtml = secs > 0 ? `<span style="font-weight:700; color:${rc.text}; font-size:0.82rem;">${formatTimerHMS(secs)}</span>` : `<span style="color:#d1d5db;">—</span>`;
                            const topicHtml = topic ? `<br><span style="font-size:0.65rem; color:#6b7280; font-weight:400; display:block; margin-top:2px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${escapeHtml(topic)}">${escapeHtml(topic)}</span>` : '';
                            html += `<td class="px-2 py-2 border-b border-gray-100 text-center" style="vertical-align:top;">${timeHtml}${topicHtml}</td>`;
                        }
                        
                        const totalSecs = subjectTotals[subj];
                        const avgSecs = daysStudiedCount > 0 ? totalSecs / daysStudiedCount : 0; // NEW: Calculate average only by studied days
                        
                        html += `<td class="px-2 py-3 border-b border-gray-100 text-center font-bold" style="color:${rc.text}; background:#f9fafb; font-size:0.82rem;">${formatTimerHMS(avgSecs)}</td>
                                 <td class="px-2 py-3 border-b border-gray-100 text-center font-bold" style="color:${rc.badge}; background:${rc.bg}; border-right:3px solid ${rc.badge}; font-size:0.82rem;">${formatTimerHMS(totalSecs)}</td>
                        </tr>`;
                    });

                    // Average row
                    html += `<tr style="background: #f8fafc;">
                        <td class="px-2 py-3 border-b border-gray-200 font-semibold text-gray-600 text-center" style="border-left:4px solid #94a3b8; font-size:0.78rem;">Avg / Subject</td>`;
                    for (let d = 0; d < numDays; d++) {
                        const avgSecs = subjectLabels.length > 0
                            ? (dayTotals[d] * 60) / subjectLabels.length
                            : 0;
                        html += `<td class="px-2 py-3 border-b border-gray-200 text-center font-semibold text-gray-500" style="font-size:0.82rem;">${formatTimerHMS(avgSecs)}</td>`;
                    }
                    const avgWeekTotal = subjectLabels.length > 0 ? weekGrandTotal / subjectLabels.length : 0;
                    const avgWeekAvg = avgWeekTotal / numDays;
                    html += `<td class="px-2 py-3 border-b border-gray-200 text-center font-semibold text-gray-500" style="font-size:0.82rem;">${formatTimerHMS(avgWeekAvg)}</td>
                             <td class="px-2 py-3 border-b border-gray-200 text-center font-semibold text-gray-500" style="font-size:0.82rem;">${formatTimerHMS(avgWeekTotal)}</td>
                    </tr>`;

                    // Total Time row
                    html += `<tr style="background: linear-gradient(90deg,#ecfdf5 0%,#d1fae5 100%);">
                        <td class="px-2 py-3 font-bold text-emerald-800 text-center" style="border-left:4px solid #10b981; border-radius:0 0 0 14px; font-size:0.82rem;">Total Time</td>`;
                    for (let d = 0; d < numDays; d++) {
                        html += `<td class="px-2 py-3 text-center font-bold" style="color:#065f46; font-size:0.92rem;">${formatTimerHMS(dayTotals[d] * 60)}</td>`;
                    }
                    const overallAvg = weekGrandTotal / numDays;
                    html += `<td class="px-2 py-3 text-center font-bold" style="color:#059669; font-size:1rem;">${formatTimerHMS(overallAvg)}</td>
                             <td class="px-2 py-3 text-center font-bold" style="color:#059669; font-size:1rem; border-right:3px solid #10b981; border-radius:0 0 14px 0;">${formatTimerHMS(weekGrandTotal)}</td>
                    </tr>`;

                    html += `</tbody></table></div>`;
                }

                // --- Detailed Colorful Bar Graph: one bar per day, stacked by subject ---
                if (subjectLabels.length > 0) {
                    html += `
                        <h4 class="text-center font-semibold text-gray-700 mb-2 mt-8">Daily Study Time by Subject (minutes)</h4>
                        <div style="width: 100%; height: 1140px;">
                            <canvas id="study-time-stacked-canvas"></canvas>
                        </div>
                    `;
                }

                // --- Render Charts ---
                studyTimeReportContent.innerHTML = html;

                if (studyTimeDailyChart) { studyTimeDailyChart.destroy(); }
                if (studyTimeSubjectChart) { studyTimeSubjectChart.destroy(); }
                if (studyTimeStackedChart) { studyTimeStackedChart.destroy(); }

                const chartTheme = getChartThemeColors();
                const dailyCtx = document.getElementById('study-time-daily-canvas').getContext('2d');
                studyTimeDailyChart = new Chart(dailyCtx, {
                    type: 'bar',
                    data: {
                        labels: chartDayLabels,
                        datasets: [{
                            label: 'Minutes',
                            data: dayTotals,
                            backgroundColor: 'rgba(16, 185, 129, 0.6)',
                            borderColor: '#10b981',
                            borderWidth: 1,
                            borderRadius: 4
                        }]
                    },
                    options: {
                        responsive: true,
                        maintainAspectRatio: false,
                        scales: {
                            x: { ticks: { color: chartTheme.tick }, grid: { color: chartTheme.grid } },
                            y: { beginAtZero: true, ticks: { color: chartTheme.tick }, grid: { color: chartTheme.grid } }
                        },
                        plugins: { legend: { display: false } }
                    }
                });

                if (subjectLabels.length > 0) {
                    const subjectCtx = document.getElementById('study-time-subject-canvas').getContext('2d');
                    studyTimeSubjectChart = new Chart(subjectCtx, {
                        type: 'pie',
                        data: {
                            labels: subjectLabels,
                            datasets: [{
                                data: subjectMinutes,
                                backgroundColor: subjectLabels.map((_, i) => subjectColors[i % subjectColors.length])
                            }]
                        },
                        options: {
                            responsive: true,
                            maintainAspectRatio: false,
                            plugins: { legend: { position: 'bottom', labels: { color: chartTheme.legend } } }
                        }
                    });

                    // Stacked bar chart: one bar per day, segments per subject
                    const stackedCtx = document.getElementById('study-time-stacked-canvas').getContext('2d');
                    const stackedDatasets = subjectLabels.map((subj, i) => ({
                        label: subj,
                        data: subjectDaySeconds[subj].map(secs => Math.round((secs / 60) * 100) / 100),
                        backgroundColor: subjectColors[i % subjectColors.length],
                        borderColor: subjectColors[i % subjectColors.length],
                        borderWidth: 1,
                        borderRadius: 3
                    }));
                    studyTimeStackedChart = new Chart(stackedCtx, {
                        type: 'bar',
                        data: {
                            labels: chartDayLabels,
                            datasets: stackedDatasets
                        },
                        options: {
                            responsive: true,
                            maintainAspectRatio: false,
                            scales: {
                                x: { stacked: true, ticks: { color: chartTheme.tick }, grid: { color: chartTheme.grid } },
                                y: { stacked: true, beginAtZero: true, ticks: { color: chartTheme.tick }, grid: { color: chartTheme.grid }, title: { display: true, text: 'Minutes', color: chartTheme.tick } }
                            },
                            plugins: { legend: { position: 'bottom', labels: { color: chartTheme.legend } } }
                        }
                    });
                } else {
                    document.getElementById('study-time-subject-canvas').parentElement.innerHTML = '<p class="text-center text-gray-400 italic py-10">No subject-wise data yet.</p>';
                }

            } catch (error) {
                console.error("Error generating study time report:", error);
                studyTimeReportContent.innerHTML = '<p class="text-center text-red-500 py-10">Could not load report.</p>';
            }
        }

        document.getElementById('print-study-time-report-btn')?.addEventListener('click', () => {
            const dailyCanvas = document.getElementById('study-time-daily-canvas');
            const subjectCanvas = document.getElementById('study-time-subject-canvas');
            const stackedCanvas = document.getElementById('study-time-stacked-canvas');
            const dailyImg = dailyCanvas ? dailyCanvas.toDataURL('image/png') : '';
            const subjectImg = subjectCanvas ? subjectCanvas.toDataURL('image/png') : '';
            const stackedImg = stackedCanvas ? stackedCanvas.toDataURL('image/png') : '';

            const tablesHtml = studyTimeReportContent.querySelectorAll('.results-table-container');
            let tablesOuterHtml = '';
            tablesHtml.forEach(t => { tablesOuterHtml += t.outerHTML; });

            const totalHtml = studyTimeReportContent.querySelector('.mb-4.text-center')?.outerHTML || '';

            const printWindow = window.open('', '_blank');
            printWindow.document.write(`
                <html>
                <head>
                    <title>Study Time Report</title>
                    <style>
                        ${getSelfHostedPrintFontsCss()}
                        body { font-family: 'Inter', 'Kalpurush', sans-serif; padding: 20px; color: #000; }
                        h2 { text-align: center; color: #059669; }
                        h4 { text-align: center; color: #374151; margin-top: 20px; }
                        img { max-width: 100%; margin: 10px 0; }
                        table { width: 100%; border-collapse: collapse; margin-top: 10px; font-size: 14px; }
                        th, td { border: 1px solid #ccc; padding: 8px; text-align: center; }
                        th { background-color: #f3f4f6; }
                        .charts-row { display: flex; gap: 20px; flex-wrap: wrap; justify-content: center; }
                        .charts-row > div { flex: 1; min-width: 300px; }
                    </style>
                </head>
                <body>
                    <h2>Study Time Report</h2>
                    ${totalHtml}
                    <div class="charts-row">
                        <div>${dailyImg ? `<img src="${dailyImg}">` : ''}</div>
                        ${subjectImg ? `<div><img src="${subjectImg}"></div>` : ''}
                    </div>
                    ${tablesOuterHtml}
                    ${stackedImg ? `<h4>Daily Study Time by Subject</h4><img src="${stackedImg}">` : ''}
                </body>
                </html>
            `);
            printWindow.document.close();
            setTimeout(() => { printWindow.print(); }, 300);
        });
        // --- END: STUDY TIME REPORT FEATURE ---
		
		// --- START: MONTH SUMMARY FEATURE ---
        const monthSummaryModal = document.getElementById('month-summary-modal');
        const monthSummaryContent = document.getElementById('month-summary-content');

        async function openMonthSummaryModal(monthId) {
            monthSummaryModal.style.display = "block";
            
            const printBtn = document.getElementById('print-month-summary-btn');
            if (printBtn) {
                printBtn.dataset.monthId = monthId; 
            }

            monthSummaryContent.innerHTML = '<p class="text-center text-gray-500 italic py-10">Loading monthly summary...</p>';
            
            try {
                const monthDocRef = doc(db, getUserPlansCollectionPath(), monthId);
                const weeksCollectionRef = collection(db, monthDocRef.path, 'weeks');
                const weeksQuerySnapshot = await getDocs(weeksCollectionRef);
                
                if (weeksQuerySnapshot.empty) {
                    monthSummaryContent.innerHTML = '<p class="text-center text-gray-500 italic py-10">No data found for this month.</p>';
                    return;
                }

                const weeksData = {};
                const subjectsSet = new Set();

                weeksQuerySnapshot.forEach(doc => {
                    const wId = doc.id;
                    const wData = doc.data();
                    weeksData[wId] = wData;
                    
                    wData.days?.forEach(day => {
                        day.rows?.forEach(row => {
                            if (row.subject && row.subject.toLowerCase() !== 'vocabulary') {
                                subjectsSet.add(row.subject);
                            }
                        });
                    });
                });

                const subjects = Array.from(subjectsSet).sort();

                let tableHtml = `
                    <div class="results-table-container">
                    <table class="w-full text-sm text-left text-gray-600 study-table border-collapse">
                        <thead class="text-xs text-gray-700 uppercase bg-gray-50 sticky top-0 z-10">
                            <tr>
                                <th class="px-4 py-3 border text-center bg-gray-100" style="min-width: 100px;">Week / Day</th>
                                ${subjects.map(sub => `<th class="px-4 py-3 border text-center bg-gray-100" style="min-width: 150px;">${escapeHtml(sub)}</th>`).join('')}
                                <th class="px-4 py-3 border text-center bg-gray-100" style="min-width: 80px;">Vocab</th> </tr>
                        </thead>
                        <tbody>
                `;

                ['week1', 'week2', 'week3', 'week4'].forEach(weekId => {
                    const weekData = weeksData[weekId];
                    if (!weekData || !weekData.days || weekData.days.length === 0) return;

                    tableHtml += `
                        <tr class="bg-emerald-50">
                            <td colspan="${subjects.length + 2}" class="px-4 py-2 font-bold text-emerald-700 text-center border">
                                ${weekId.replace('week', 'Week ')}
                            </td>
                        </tr>
                    `;

                    weekData.days.forEach(day => {
                        tableHtml += `<tr class="hover:bg-gray-50 summary-row">`;
                        
                        tableHtml += `<td class="px-4 py-3 border font-medium text-gray-900 whitespace-nowrap text-center">Day ${day.dayNumber}</td>`;
                        
                        subjects.forEach(subject => {
                            // --- MODIFIED FILTER LOGIC ---
                            // Only show topics if the row is CHECKED (completed)
                            const topics = day.rows
                                ?.filter(r => r.subject === subject && r.topic && r.completed)
                                .map(r => r.topic) || [];
                                
                            const cellContent = createSummaryCellHtml(topics);
                            tableHtml += `<td class="px-4 py-3 border align-top summary-cell">${cellContent}</td>`;
                        });

                        let vocabCount = 0;
                        day.rows?.forEach(row => {
                            // EXCEPTION: Vocab count includes ALL rows
                            if (row.subject && row.subject.toLowerCase() === 'vocabulary' && row.vocabData) {
                                vocabCount += row.vocabData.length;
                            }
                        });
                        tableHtml += `<td class="px-4 py-3 border align-middle text-center font-bold text-gray-700">${vocabCount}</td>`;
                });
                }); 

                tableHtml += `</tbody></table></div>`;
                monthSummaryContent.innerHTML = tableHtml;
                updateSummaryButtons();

            } catch (error) {
                console.error("Error generating month summary:", error);
                monthSummaryContent.innerHTML = '<p class="text-center text-red-500 py-10">Could not load summary.</p>';
            }
        }
        // --- END: MONTH SUMMARY FEATURE ---
       
		function attachWeekEventListeners(monthElement, monthId) {
             const weeklyPlansContainer = monthElement.querySelector('.weekly-plans-container');

             weeklyPlansContainer.addEventListener('click', async (e) => {
                 const target = e.target;
                 const button = target.closest('button');
                 const weekSection = target.closest('.week-section');
                 if (!weekSection) return;
                 const weekId = weekSection.dataset.weekId;
                 const daySection = target.closest('.day-section');
                 const row = target.closest('tr');
				
				
				// --- START: NEW COLLAPSE/EXPAND LOGIC ---
                 if ((target.closest('.day-toggle-btn') || target.closest('.day-section-header')) && !target.closest('.day-main-timer-widget') && !target.closest('.day-header-actions') && !target.closest('.day-date-input')) {
                    // বাটন বা হেডারের যেকোনো জায়গায় ক্লিক করলে
                    if (button && button.classList.contains('delete-day-btn')) {
                        // --- START: FIX ---
                        // This is the delete button, handle it here
                        e.preventDefault(); // Stop it from toggling
                        confirmDeleteDay(monthId, weekId, daySection);
                        // --- END: FIX ---
                    } else {
                        e.preventDefault();
                        const dayToToggle = target.closest('.day-section');
                        if (!dayToToggle) return; // Safety check

                        const isExpanding = dayToToggle.classList.contains('is-collapsed');

                        // --- START: NEW ACCORDION LOGIC ---
                        
                        // --- START: NEW ACCORDION LOGIC (WITH SCROLL FIX) ---
                        
                        if (!isExpanding) {
                            // The user is clicking an already-open day to collapse it.
                            dayToToggle.classList.add('is-collapsed');
                        } else {
                            // The user is clicking a collapsed day to expand it.
                            
                            // 1. Find the parent month container
                            const monthElement = dayToToggle.closest('.card[data-month-id]');
                            if (!monthElement) return;

                            // 2. Collapse all other open days within this month
                            monthElement.querySelectorAll('.day-section:not(.is-collapsed)').forEach(openDay => {
                                openDay.classList.add('is-collapsed');
                            });

                            // 3. Expand the target day
                            dayToToggle.classList.remove('is-collapsed');

                            // No auto-scroll on expand; keep the user's current scroll position.
                        }
                        
                        // --- END: NEW ACCORDION LOGIC ---
                        if (window.recalcSticky) setTimeout(window.recalcSticky, 50);
                    }
                    return; // টগল করার পর আর কিছু করার দরকার নেই
                 }
                 // --- END: NEW COLLAPSE/EXPAND LOGIC ---
				 
				 
                 // Handle vocab word click
                 if (target.closest('.vocab-word') && !daySection?.classList.contains('editing')) {
                     e.preventDefault();
                     showVocabMeaning(target.closest('.vocab-word'));
                     return;
                 }

                 // Handle vocab row expand/collapse — click anywhere on the row (normal and edit mode)
                 const vocabRowEl = target.closest('tr[data-vocab-collapsed]');
                 if (vocabRowEl && !button && !target.closest('input, textarea, select, .icon-button, .action-button, .delete-vocab-pair-btn, .add-vocab-pair-btn, .add-vocab-code-btn, .add-story-btn, .timer-total-edit-btn, .timer-edit-wrap, .timer-edit-input')) {
                     e.preventDefault();
                     const expandable = vocabRowEl.querySelector('.vocab-expandable-content');
                     const hint = vocabRowEl.querySelector('.vocab-collapsed-hint');
                     const isCollapsed = vocabRowEl.dataset.vocabCollapsed === 'true';
                     if (isCollapsed) {
                         if (expandable) expandable.style.display = '';
                         if (hint) hint.style.display = 'none';
                         vocabRowEl.dataset.vocabCollapsed = 'false';
                     } else {
                         if (expandable) expandable.style.display = 'none';
                         if (hint) hint.style.display = '';
                         vocabRowEl.dataset.vocabCollapsed = 'true';
                     }
                     return;
                 }


                 // Handle Done/Undone button click
                 if (target.closest('.done-btn') && !target.closest('.done-btn').disabled) {
                     e.preventDefault();
                     const doneBtn = target.closest('.done-btn');
                     doneBtn.blur();
                     if (!daySection?.classList.contains('editing')) {
                         rememberActiveStudyDay(monthId, weekId, parseInt(daySection.dataset.dayIndex));
                         // 1. Instant visual feedback — toggle button state and row style
                         const nowCompleted = !doneBtn.classList.contains('done-btn-completed');
                         doneBtn.classList.toggle('done-btn-completed', nowCompleted);
                         doneBtn.classList.toggle('done-btn-pending', !nowCompleted);
                         doneBtn.innerHTML = nowCompleted
                             ? '<i class="fas fa-check-circle mr-1"></i> Done'
                             : '<i class="far fa-circle mr-1"></i> Done';
                         row?.classList.toggle('row-completed', nowCompleted);

                         (async () => {
                            setSyncStatus("Syncing...", "yellow");

                            const dayIndex = parseInt(daySection.dataset.dayIndex);
                            const monthDocRef = doc(db, getUserPlansCollectionPath(), monthId);

                            isCheckboxClickGlobal = { weekId: weekId, dayIndex: dayIndex };

                            // --- RACE-CONDITION FIX ---
                            // Wait for any in-flight story save on this week doc
                            // to finish before reading the cache below.
                            if (window._pendingStorySave) {
                                await window._pendingStorySave;
                            }

                            const parseResult = await parseAndPrepareSaveData(daySection, weekId, true);

                            if (parseResult === null) {
                                setSyncStatus("Error", "red");
                                // Revert button and row on error
                                doneBtn.classList.toggle('done-btn-completed', !nowCompleted);
                                doneBtn.classList.toggle('done-btn-pending', nowCompleted);
                                doneBtn.innerHTML = !nowCompleted
                                    ? '<i class="fas fa-check-circle mr-1"></i> Done'
                                    : '<i class="far fa-circle mr-1"></i> Done';
                                row?.classList.toggle('row-completed', !nowCompleted);
                                return;
                            }

                            const { updatedRows, updatePayload } = parseResult;

                            if (activeWeeksDataCache && activeWeeksDataCache[weekId]) {
                                activeWeeksDataCache[weekId].days = updatePayload.days;
                            }

                            updateWeeklyProgressUI(monthId, weekId, updatePayload);
                            const dayDataForProgress = { rows: updatedRows };
                            updateDailyProgressUI(monthId, weekId, dayIndex, dayDataForProgress);

                            await saveDataToFirebase(monthDocRef, updatePayload, true);

                            setSyncStatus("Synced", "green");
                         })();
                     }
                     return;
                 }
				 
				 
                 // Handle other button clicks
                 if (!button) return;
                 e.preventDefault();

                 // Edit/Save Day Button
                 if (button.classList.contains('edit-day-btn') || button.classList.contains('save-day-btn')) {
                     rememberActiveStudyDay(monthId, weekId, parseInt(daySection.dataset.dayIndex));
                     const isEditing = daySection.classList.contains('editing');
                     toggleDayEditMode(monthId, weekId, daySection, !isEditing);
                 }
                 // Add Normal Row Button (Edit Mode)
                 else if (button.classList.contains('add-normal-row-btn')) { addRowToDay(monthId, weekId, daySection, 'normal'); }
                 // Add Vocab Row Button (Edit Mode)
                 else if (button.classList.contains('add-vocab-row-btn')) { addRowToDay(monthId, weekId, daySection, 'vocabulary'); }
                 // Add/Edit Story Button (Edit Mode - Req 5)
                 else if (button.classList.contains('add-story-btn')) {
                     const dayIndex = parseInt(daySection.dataset.dayIndex);
                     // Find the parent row
                     const vocabRow = button.closest('tr.vocab-row');
                     if (vocabRow) {
                        const vocabRowIndex = parseInt(vocabRow.dataset.rowIndex);
                        openEditStoryModal(monthId, weekId, dayIndex, vocabRowIndex);
                     } else {
                        showCustomAlert("Error finding vocab row for story.", "error");
                     }
                 }
				 
				 // --- START: NEW ROW-LEVEL MCQ LISTENERS (Req 1) ---
                 else if (button.classList.contains('add-row-mcq-btn')) {
                    const dayIndex = parseInt(daySection.dataset.dayIndex);
                    const rowIndex = parseInt(button.dataset.rowIndex);
                    openAddMcqModal(monthId, weekId, dayIndex, rowIndex);
                 }
                 else if (button.classList.contains('view-row-mcq-btn')) {
                    const dayIndex = parseInt(daySection.dataset.dayIndex);
                    const rowIndex = parseInt(button.dataset.rowIndex);
                    openViewMcqModal(monthId, weekId, dayIndex, rowIndex);
                 }
                 else if (button.classList.contains('test-row-mcq-btn')) {
                    const dayIndex = parseInt(daySection.dataset.dayIndex);
                    const rowIndex = parseInt(button.dataset.rowIndex);
                    startMcqQuiz(monthId, weekId, dayIndex, rowIndex);
                 }
                 // --- END: NEW ROW-LEVEL MCQ LISTENERS ---
				 
				 
				 // --- MODIFIED CLICK HANDLER WITH LOGS ---
                 else if (button.classList.contains('add-vocab-code-btn')) {
                     console.log("Checkpoint 1: 'Add with Code' button clicked.");
                     const vocabRow = target.closest('tr.vocab-row'); // Find parent row
                     if (vocabRow) {
                         console.log("Checkpoint 2: Found vocabRow:", vocabRow);
                         const vocabContainer = vocabRow.querySelector('.vocab-edit-container');
                         if (vocabContainer) {
                             console.log("Checkpoint 3: Found vocabContainer:", vocabContainer);
                             openVocabCodeModal(vocabContainer);
                         } else {
                             console.error("CRITICAL: Found row, but NOT '.vocab-edit-container' inside it.");
                         }
                     } else {
                         console.error("CRITICAL: Could not find parent 'tr.vocab-row'.");
                     }
                 }
                 // --- END MODIFIED BLOCK ---
                 // Delete Row Button (Edit Mode)
                 else if (button.classList.contains('delete-row-btn')) {
                    if (row.classList.contains('vocab-row')) {
                        confirmDeleteRow(monthId, weekId, daySection, row);
                    } else {
                        const rowIndex = parseInt(row.dataset.rowIndex);
                        deleteRow(monthId, weekId, daySection, row, rowIndex);
                    }
                 }
                 // Delete Day Button (Edit Mode)
                 else if (button.classList.contains('delete-day-btn')) { confirmDeleteDay(monthId, weekId, daySection); }
                 // Add Vocab Pair Button (Edit Mode)
                 else if (button.classList.contains('add-vocab-pair-btn')) { addVocabPairInputs(button.closest('.vocab-edit-container')); }
                 // Delete Vocab Pair Button (Edit Mode)
                 else if (button.classList.contains('delete-vocab-pair-btn')) { deleteVocabPairInputs(button.closest('.vocab-pair')); }
                 // Read Story Button (Normal Mode)
                 else if (button.classList.contains('read-story-btn')) {
                     const dayIndex = parseInt(daySection.dataset.dayIndex);
                     const rowIndex = parseInt(row.dataset.rowIndex);
                     readStory(monthId, weekId, dayIndex, rowIndex);
                 }
				 
                 else if (button.classList.contains('quiz-btn')) {
                     const dayIndex = parseInt(daySection.dataset.dayIndex);
                     const rowIndex = parseInt(row.dataset.rowIndex);
                     handleVocabQuizButtonClick(monthId, weekId, dayIndex, rowIndex);
                 }
                 // --- END: QUIZ BUTTON HANDLER ---



                 else if (button.classList.contains('study-time-report-btn')) {
                     openStudyTimeReportModal(monthId, weekId);
                 }
                 // Add Day Button / Add First Day
                 else if (button.classList.contains('add-day-btn') || button.classList.contains('add-first-day-btn')) {
                     addNewDay(monthId, weekId, weekSection);
                 }
             });

            // Add global click listener to close vocab popups
            document.addEventListener('click', function (event) {
                if (!event.target.closest('.vocab-word')) {
                    document.querySelectorAll('.vocab-word.active').forEach(v => v.classList.remove('active'));
                }
            });
        }


        // Toggle Edit Mode - Updated for "Saving..." Indicator (Blocking Save)
        async function toggleDayEditMode(monthId, weekId, daySection, enterEditMode) {
             const dayIndex = parseInt(daySection.dataset.dayIndex);
             const tableBody = daySection.querySelector('tbody');
             const editButton = daySection.querySelector('.edit-day-btn'); 
             const saveButton = daySection.querySelector('.save-day-btn'); 
             const editModeControls = daySection.querySelector('.edit-mode-controls');
             const deleteDayButton = daySection.querySelector('.delete-day-btn');
             const actionsHeader = daySection.querySelector('.actions-header');
             const completionPercHeader = daySection.querySelector('.completion-perc-header');

             setSyncStatus("Syncing...", "yellow");

             if (enterEditMode) {
                 // --- ENTERING EDIT MODE ---
                 daySection.classList.add('editing');
				 daySection.classList.remove('is-collapsed'); 
                 editButton.classList.add('hidden'); 
                 saveButton.classList.remove('hidden');
                 editModeControls.classList.remove('hidden'); 
                 deleteDayButton.classList.remove('hidden');
                 actionsHeader.classList.remove('hidden');
                 completionPercHeader.classList.remove('hidden');

                 // --- LOAD DATA ---
                 let dayData = null;
                 if (activeWeeksDataCache && activeWeeksDataCache[weekId] && activeWeeksDataCache[weekId].days) {
                     dayData = activeWeeksDataCache[weekId].days[dayIndex];
                 }

                 if (!dayData) {
                     console.warn("Cache miss. Fetching from network...");
                     const weekDocRef = doc(db, getUserPlansCollectionPath(), monthId, 'weeks', weekId);
                     const weekDocSnap = await getDoc(weekDocRef);
                     dayData = weekDocSnap.exists() ? weekDocSnap.data().days[dayIndex] : null;
                 }
                 
                 if (!dayData) { console.error("Could not find day data to edit."); setSyncStatus("Error", "red"); return; }

                 tableBody.innerHTML = dayData.rows.map((rowData, rowIndex) =>
                    createTableRow(monthId, weekId, dayIndex, rowIndex, rowData, true) 
                 ).join('');
                 
                 setSyncStatus("Editing...", "blue");
             }

			else {
                 // --- SAVING AND EXITING (INSTANT / OPTIMISTIC) ---
                 
                 // 1. Stop autosave
                 if (autosaveTimer) clearTimeout(autosaveTimer);
                 if (daySection.autosaveHandler) {
                     daySection.removeEventListener('input', daySection.autosaveHandler);
                     daySection.autosaveHandler = null;
                 }

                 // --- RACE-CONDITION FIX ---
                 // If a story is currently being saved in the background, wait for
                 // it to finish (and update the cache) before we read the cache
                 // below — otherwise this save reads a stale days array (without
                 // the story) and overwrites the story that was just saved.
                 if (window._pendingStorySave) {
                     setSyncStatus("Saving story first...", "yellow");
                     await window._pendingStorySave;
                 }
                 
                 // 2. Parse Data Immediately
                 const monthDocRef = doc(db, getUserPlansCollectionPath(), monthId);
                 const parseResult = await parseAndPrepareSaveData(daySection, weekId);
                 
                 if (parseResult === null) {
                     setSyncStatus("Error", "red");
                     return; 
                 }
                 
                 const { updatedRows, updatePayload } = parseResult;

                 // 3. Update Cache INSTANTLY
                 if (activeWeeksDataCache && activeWeeksDataCache[weekId]) {
                     activeWeeksDataCache[weekId].days = updatePayload.days;
                 }

                 // 4. Update UI INSTANTLY (Don't wait for internet)
                 daySection.classList.remove('editing');
                 daySection.classList.remove('is-collapsed'); 
                 
                 editButton.classList.remove('hidden'); 
                 saveButton.classList.add('hidden');
                 editModeControls.classList.add('hidden');
                 deleteDayButton.classList.add('hidden');
                 actionsHeader.classList.add('hidden');
                 completionPercHeader.classList.add('hidden');

                 // Redraw the table in Read-Only mode immediately
                 tableBody.innerHTML = updatedRows.map((rowData, rowIndex) =>
                    createTableRow(monthId, weekId, dayIndex, rowIndex, rowData, false)
                 ).join('');
                 
                 tickAllTimers();
                 // Update progress bars
                 const dayDataForProgress = { rows: updatedRows };
                 updateDailyProgressUI(monthId, weekId, dayIndex, dayDataForProgress);
                 
                 // Reset Save Button State
                 saveButton.innerHTML = `<i class="fas fa-save mr-1"></i> Save`;
                 saveButton.disabled = false;
                 
                 // Scroll position preserved intentionally after save.

                 // 5. Send to Firebase in BACKGROUND (No await)
                 // This allows the user to continue working while we upload silently
                 setSyncStatus("Syncing...", "yellow");
                 
                 saveDataToFirebase(monthDocRef, updatePayload, true, weekId)
                    .then(() => {
                        console.log("Background save complete.");
                        setSyncStatus("Synced", "green");
                    })
                    .catch((error) => {
                        console.error("Background save failed:", error);
                        showCustomAlert("Save failed! Please check your connection.", "error");
                        setSyncStatus("Error", "red");
                    });
             }
        }
		
		async function parseAndPrepareSaveData(daySection, weekId, isCheckboxClick = false) {
            try {
                const dayIndex = parseInt(daySection.dataset.dayIndex);
                let freshDaysArray = [];
                
                // 1. Try Reading from Cache (Robust Check)
                if (typeof activeWeeksDataCache !== 'undefined' && 
                    activeWeeksDataCache[weekId] && 
                    activeWeeksDataCache[weekId].days &&
                    activeWeeksDataCache[weekId].days[dayIndex]
                   ) {
                    freshDaysArray = JSON.parse(JSON.stringify(activeWeeksDataCache[weekId].days));
                } 
                else {
                    // 2. Fallback to Network
                    console.log(`Cache miss for Day ${dayIndex}. Fetching from network...`);
                    const monthId = daySection.closest('.card[data-month-id]').dataset.monthId;
                    const weekDocRef = doc(db, getUserPlansCollectionPath(), monthId, 'weeks', weekId);
                    const weekDocSnap = await getDoc(weekDocRef);
                    
                    if (weekDocSnap.exists()) {
                        freshDaysArray = weekDocSnap.data().days || [];
                        // Refill cache
                        if (typeof activeWeeksDataCache === 'undefined') activeWeeksDataCache = {};
                        if (!activeWeeksDataCache[weekId]) activeWeeksDataCache[weekId] = {};
                        activeWeeksDataCache[weekId].days = freshDaysArray;
                    } else {
                        throw new Error("Week document not found.");
                    }
                }
                
                const currentDayData = freshDaysArray[dayIndex];
                if (!currentDayData) {
                    throw new Error(`Day data for index ${dayIndex} not found.`);
                }
                
                const updatedRows = [];
                const rowElements = daySection.querySelectorAll('tbody tr');

                rowElements.forEach((row) => {
                    let existingRowIndex = parseInt(row.dataset.rowIndex);
                    const existingRowData = (!isNaN(existingRowIndex) && existingRowIndex !== -1 && currentDayData.rows?.[existingRowIndex]) 
                        ? currentDayData.rows[existingRowIndex] 
                        : {};

                    let subject, topic, comment, completed, completionPercentage, vocabData = null, story, mcqData = null;

                    if (daySection.classList.contains('editing') && !isCheckboxClick) {
                         subject = (row.querySelector('.subject-input')?.value || '').trim();
                         comment = (row.querySelector('.comment-input')?.value || '').trim();
                         completed = existingRowData.completed || false;
                         const percInput = row.querySelector('.completion-perc-input')?.value;
                         completionPercentage = parsePercentage(percInput);
                         story = (subject.toLowerCase() === 'vocabulary') ? (existingRowData.story || null) : null;
                         
                         const mcqBtn = row.querySelector('.add-row-mcq-btn');
                         if (mcqBtn && mcqBtn.dataset.tempMcq) {
                             mcqData = JSON.parse(mcqBtn.dataset.tempMcq);
                         } else {
                             mcqData = existingRowData.mcqData || null;
                         }

                         if (row.classList.contains('vocab-row')) {
                             subject = 'Vocabulary';
                             vocabData = [];
                             row.querySelectorAll('.vocab-pair').forEach(pairEl => {
                                 const word = pairEl.querySelector('.vocab-word-input')?.value.trim();
                                 const meaning = pairEl.querySelector('.vocab-meaning-input')?.value.trim();
                                 const antonym = pairEl.querySelector('.vocab-antonym-input')?.value.trim();
                                 if (word) { vocabData.push({ word: word, meaning: meaning || '', antonym: antonym || '' }); }
                             });
                             topic = null;
                         } else {
                             topic = (row.querySelector('.topic-input')?.value || '').trim();
                             vocabData = null;
                         }
                    } else { 
                         completed = row.querySelector('.done-btn')?.classList.contains('done-btn-completed') || false;
                         subject = existingRowData.subject; 
                         topic = existingRowData.topic; 
                         comment = existingRowData.comment;
                         completionPercentage = existingRowData.completionPercentage; 
                         vocabData = existingRowData.vocabData; 
                         story = existingRowData.story;
                         mcqData = existingRowData.mcqData; 
                     }
                     
                     updatedRows.push({ subject: subject || '', topic: topic || null, comment: comment || '', completed: completed || false, completionPercentage: completionPercentage ?? null, vocabData: vocabData || null, story: story || null, mcqData: mcqData || null, timer: existingRowData.timer || null });
                });
                
                freshDaysArray[dayIndex].rows = updatedRows;
                const updatePayload = { days: freshDaysArray };
                
                return { updatedRows, updatePayload };

            } catch (error) {
                console.error("Error parsing day plan from DOM:", error);
                showCustomAlert("Error reading data. Cannot save.", "error");
                return null;
            }
        }
		
		
       /**
         * Step 2: Save to Database (UPDATED: Accepts explicit WeekID)
         */
        async function saveDataToFirebase(monthDocRef, updatePayload, isAutosave = false, passedWeekId = null) {
            try {
                if (!isAutosave) {
                    setSyncStatus("Syncing...", "yellow");
                }
                
                const editingDay = document.querySelector('.day-section.editing, .day-section.saving'); 
                
                let weekId = passedWeekId; // 1. Use passed ID if available
                let dayIndexForTimestamp = null;
                let wasCheckboxClick = false;

                // 2. If no ID passed, try to determine from context
                if (!weekId) {
                    if (isAutosave && editingDay) {
                        // Autosave from typing
                        weekId = editingDay.closest('.week-section').dataset.weekId;
                    } else if (isCheckboxClickGlobal) { 
                        // Checkbox click
                        weekId = isCheckboxClickGlobal.weekId;
                        dayIndexForTimestamp = isCheckboxClickGlobal.dayIndex;
                        wasCheckboxClick = true;
                        isCheckboxClickGlobal = null; 
                    } else {
                        // Manual Save (Fallback for old logic)
                        const savingDay = document.querySelector('.day-section.saving');
                        if (savingDay) {
                            weekId = savingDay.closest('.week-section').dataset.weekId;
                            savingDay.classList.remove('saving'); 
                        } else if (editingDay) {
                            // Support blocking save where class is still 'editing'
                            weekId = editingDay.closest('.week-section').dataset.weekId;
                        }
                    }
                }

                if (!weekId) {
                    throw new Error("Could not determine weekId for save operation.");
                }

                // --- PARALLEL SAVE ---
                const savePromises = [];
                const weekDocRef = doc(db, monthDocRef.path, 'weeks', weekId);
                savePromises.push( updateDoc(weekDocRef, updatePayload) );
                
                if (wasCheckboxClick) {
                    const monthUpdatePayload = { 
                        lastCompletedDay: { 
                            timestamp: Timestamp.now(), 
                            weekId: weekId, 
                            dayIndex: dayIndexForTimestamp 
                        } 
                    };
                    // Suppress the month snapshot so it doesn't re-render and shift the page
                    window._suppressMonthSnapshot = true;
                    savePromises.push( updateDoc(monthDocRef, monthUpdatePayload) );
                }

                await Promise.all(savePromises);
                // Clear flag after snapshot has had time to fire and be ignored
                if (wasCheckboxClick) {
                    setTimeout(() => { window._suppressMonthSnapshot = false; }, 2000);
                }
                
                // Update Cache
				if (activeWeeksDataCache && activeWeeksDataCache[weekId]) {
                    if (updatePayload.days) {
                        activeWeeksDataCache[weekId].days = updatePayload.days;
                        console.log("Global cache updated with saved data.");
                    }
                }
				
                if (wasCheckboxClick) console.log("Updated lastCompletedDay timestamp.");
                
                console.log("Save successful.");
                if (!isAutosave) {
                    setSyncStatus("Synced", "green");
                }
            } catch (error) {
                console.error("Error saving day plan to Firebase:", error);
                showCustomAlert("Error saving changes. Please check your connection.", "error");
                setSyncStatus("Error", "red");
                throw error; // Re-throw so the caller knows it failed
            }
        }
	
	// Missing Function: Handles Autosave (Background Save without UI toggle)
        async function saveDayPlan(monthId, weekId, daySection, isAutosave = true) {
            try {
                // --- RACE-CONDITION FIX ---
                // If a story is currently being saved in the background, wait for
                // it to finish (and update the cache) before we read the cache
                // and write the whole days array back — otherwise this save can
                // silently wipe out the story that was just saved.
                if (window._pendingStorySave) {
                    if (!isAutosave) setSyncStatus("Saving story first...", "yellow");
                    await window._pendingStorySave;
                }

                // 1. Parse data from DOM
                const parseResult = await parseAndPrepareSaveData(daySection, weekId);
                if (!parseResult) return;

                const { updatedRows, updatePayload } = parseResult;

                // 2. Update Cache Instantly (Crucial for Autosave too)
                if (activeWeeksDataCache && activeWeeksDataCache[weekId]) {
                    activeWeeksDataCache[weekId].days = updatePayload.days;
                }

                // 3. Save to Firebase
                const monthDocRef = doc(db, getUserPlansCollectionPath(), monthId);
                await saveDataToFirebase(monthDocRef, updatePayload, isAutosave);

            } catch (error) {
                // --- FIX: don't swallow save failures silently ---
                // This used to only log to console.error, so if this path's
                // Firestore write failed (offline, permission error, etc.) the
                // person would see no indication anything was wrong at all.
                console.error("Autosave failed:", error);
                setSyncStatus("Error", "red");
                showCustomAlert("Save failed! Please check your connection.", "error");
            }
        }
        

         // Add Row (normal or vocab)
        function addRowToDay(monthId, weekId, daySection, type = 'normal') {
             const dayIndex = parseInt(daySection.dataset.dayIndex);
             const tableBody = daySection.querySelector('tbody');
             let maxIndex = -1;
             tableBody.querySelectorAll('tr').forEach(tr => { const idx = parseInt(tr.dataset.rowIndex); if (idx > maxIndex) maxIndex = idx; });
             const newRowIndex = maxIndex + 1;

             let newRowData;
             if (type === 'vocabulary') { newRowData = { subject: 'Vocabulary', topic: null, completed: false, comment: '', completionPercentage: null, vocabData: [{ word: '', meaning: '', antonym: '' }], story: null }; }
             else { newRowData = { subject: '', topic: '', completed: false, comment: '', completionPercentage: null, vocabData: null, story: null }; }

             const newRowHtml = createTableRow(monthId, weekId, dayIndex, newRowIndex, newRowData, true);
             tableBody.insertAdjacentHTML('beforeend', newRowHtml);
         }

        // Add/Delete Vocab Pair Inputs
function addVocabPairInputs(container, word = '', meaning = '', antonym = '') {
             console.log("Checkpoint 8: addVocabPairInputs called with:", word, meaning, antonym);
             const newPairIndex = container.querySelectorAll('.vocab-pair').length;
             const pairHtml = `<div class="vocab-pair" data-pair-index="${newPairIndex}">
                                 <input type="text" class="vocab-input vocab-word-input" placeholder="Word" value="${escapeHtml(word)}">
                                 <input type="text" class="vocab-input vocab-meaning-input" placeholder="Meaning" value="${escapeHtml(meaning)}">
                                 <input type="text" class="vocab-input vocab-antonym-input" placeholder="Antonym" value="${escapeHtml(antonym)}">
                                 <button type="button" class="icon-button delete-vocab-pair-btn" title="Delete Pair"><i class="fas fa-times text-red-500"></i></button>
                             </div>`;

             // --- ROBUST FIX ---
             // Find the specific button container div we just named
             const buttonContainer = container.querySelector('.vocab-button-container');
             
             if (buttonContainer) {
                 console.log("Checkpoint 9: Found button container, inserting HTML.");
                 // Insert the new pair *before* that button container
                 buttonContainer.insertAdjacentHTML('beforebegin', pairHtml);
             } else {
                 // This will now show a RED error if it fails
                 console.error("CRITICAL: Could not find '.vocab-button-container' to insert new pair.");
             }
         }
         function deleteVocabPairInputs(pairElement) {
             const container = pairElement.closest('.vocab-edit-container');
             if (container && container.querySelectorAll('.vocab-pair').length > 1) { pairElement.remove(); }
             else { showCustomAlert("Cannot delete the last word/meaning pair."); }
         }
		 
		 // --- NEW Vocab Code Modal Functions ---

        function openVocabCodeModal(vocabContainer) {
            console.log("Checkpoint 4: openVocabCodeModal called.");
            if (!vocabContainer) {
                console.error("CRITICAL: openVocabCodeModal was called with a NULL container. Target will not be set.");
                // We still show the modal, but it won't work
            }
            currentVocabCodeTarget = vocabContainer;
            console.log("Checkpoint 5: currentVocabCodeTarget set to:", currentVocabCodeTarget);
            document.getElementById('vocab-code-textarea').value = ''; // Clear textarea
            document.getElementById('vocab-code-modal').style.display = "block";
            document.getElementById('vocab-code-textarea').focus();
        }

        function closeVocabCodeModal() {
            document.getElementById('vocab-code-modal').style.display = "none";
            document.getElementById('vocab-code-textarea').value = '';
            currentVocabCodeTarget = null;
        }

        function handleSaveVocabCode() {
            console.log("Checkpoint 6: 'Save & Add Pairs' button clicked. handleSaveVocabCode FIRED.");
            
            if (!currentVocabCodeTarget) {
                console.error("CRITICAL: Save failed because currentVocabCodeTarget is NULL.");
                return;
            }
            
            console.log("Checkpoint 7: Save function has a valid target:", currentVocabCodeTarget);
            const container = currentVocabCodeTarget;
            const text = document.getElementById('vocab-code-textarea').value.trim();
            if (!text) {
                console.log("Text area is empty. Closing modal.");
                closeVocabCodeModal();
                return;
            }

            // Check if the last pair is empty and remove it, so we don't have an empty row.
            const allPairs = container.querySelectorAll('.vocab-pair');
            if (allPairs.length > 0) {
                const lastPair = allPairs[allPairs.length - 1];
                const lastWordInput = lastPair.querySelector('.vocab-word-input');
                const lastMeaningInput = lastPair.querySelector('.vocab-meaning-input');
                const lastAntonymInput = lastPair.querySelector('.vocab-antonym-input');
                if (lastWordInput.value.trim() === '' && lastMeaningInput.value.trim() === '' && (!lastAntonymInput || lastAntonymInput.value.trim() === '')) {
                    lastPair.remove();
                }
            }

            console.log("Parsing text:", text);
            const pairs = text.split(';');

            // --- REPLACED LOGIC ---
            // Format: word, meaning - synonym @ antonym;
            pairs.forEach(pairStr => {
                const pair = pairStr.trim();
                if (pair) {
                    let word = '';
                    let meaning = '';
                    let antonym = '';

                    // First, split off the antonym (comes after "@")
                    let mainPart = pair;
                    const atIndex = pair.indexOf('@');
                    if (atIndex !== -1) {
                        mainPart = pair.substring(0, atIndex).trim();
                        antonym = pair.substring(atIndex + 1).trim();
                    }

                    const commaIndex = mainPart.indexOf(',');

                    if (commaIndex === -1) {
                        // No comma found, treat the whole thing as a word
                        word = mainPart.trim();
                    } else {
                        // Comma found, split into word and meaning
                        word = mainPart.substring(0, commaIndex).trim();
                        meaning = mainPart.substring(commaIndex + 1).trim();
                    }

                    if (word) { // Check if the word is not empty
                        console.log("Adding pair:", word, meaning, antonym); 
                        addVocabPairInputs(container, word, meaning, antonym);
                    }
                }
            });
            // --- END REPLACED LOGIC ---

            // Add one new empty pair for the user to manually add more
            addVocabPairInputs(container, '', '', '');

            closeVocabCodeModal();
        }
        // Add listener for the new modal's save button
        document.getElementById('save-vocab-code-btn').addEventListener('click', handleSaveVocabCode);

        // --- Delete Operations ---
         function confirmDeleteRow(monthId, weekId, daySection, rowElement) {
             const rowIndex = parseInt(rowElement.dataset.rowIndex);
             showConfirmationModal("Delete Row", "Are you sure you want to delete this row? This action cannot be undone.", () => deleteRow(monthId, weekId, daySection, rowElement, rowIndex));
         }
         async function deleteRow(monthId, weekId, daySection, rowElement, rowIndex) {
            rowElement.remove(); // Remove from UI
            console.log("Row removed from UI. Awaiting final save.");
            setSyncStatus("Unsaved changes", "yellow"); // Show that changes are pending

            // --- Database save removed. The save will happen when the user clicks the main 'Save' button. ---

            // Re-index remaining rows in the UI so the save function works correctly
            daySection.querySelectorAll('tbody tr').forEach((tr, newIdx) => {
                tr.dataset.rowIndex = newIdx;
                tr.id = `row-${monthId}-${weekId}-${daySection.dataset.dayIndex}-${newIdx}`;
            });
         }
         function confirmDeleteDay(monthId, weekId, daySection) {
             const dayIndex = parseInt(daySection.dataset.dayIndex);
             const dayNum = daySection.querySelector('h4').textContent;
             showConfirmationModal(`Delete ${dayNum}`, `Are you sure you want to delete all entries for ${dayNum}? This action cannot be undone.`, () => deleteDay(monthId, weekId, daySection, dayIndex));
         }
		 
         // Delete Day (UPDATED: Robust Cache-Aware)
         async function deleteDay(monthId, weekId, daySection, dayIndex) {
            if (!currentUser || !userId) return;
            
            const weekSection = daySection.closest('.week-section');
            setSyncStatus("Deleting...", "yellow");
            
            try {
                // 1. GET DATA (Try Cache First, then Network)
                let daysArray = [];
                
                // Try Cache
                if (activeWeeksDataCache && activeWeeksDataCache[weekId] && activeWeeksDataCache[weekId].days) {
                    // Deep copy to avoid reference issues
                    daysArray = JSON.parse(JSON.stringify(activeWeeksDataCache[weekId].days));
                } else {
                    // Fallback to Network
                    const weekDocRef = doc(db, getUserPlansCollectionPath(), monthId, 'weeks', weekId);
                    const weekDocSnap = await getDoc(weekDocRef);
                    if (weekDocSnap.exists()) {
                        daysArray = weekDocSnap.data().days || [];
                    }
                }

                // 2. VALIDATE & MODIFY
                if (!daysArray[dayIndex]) {
                     console.warn("Day index not found in data. UI might be out of sync.");
                     daySection.remove(); // Just remove UI element
                     setSyncStatus("Synced", "green");
                     return; 
                }

                // Remove the day
                daysArray.splice(dayIndex, 1);

                // Renumber remaining days
                daysArray.forEach((day, idx) => {
                    day.dayNumber = idx + 1;
                });

                // 3. SAVE TO FIREBASE
                const weekDocRef = doc(db, getUserPlansCollectionPath(), monthId, 'weeks', weekId);
                await updateDoc(weekDocRef, { days: daysArray });

                // 4. UPDATE CACHE INSTANTLY (Crucial Step)
                if (activeWeeksDataCache && activeWeeksDataCache[weekId]) {
                    activeWeeksDataCache[weekId].days = daysArray;
                }

                // 5. UPDATE UI (Re-render container to fix numbers)
                const daysContainer = weekSection.querySelector('.days-container');
                if (daysContainer) {
                    daysContainer.innerHTML = ''; // Clear
                    if (daysArray.length === 0) {
                        daysContainer.innerHTML = '<p class="text-gray-500 italic text-sm py-4 text-center">No days added yet.</p>';
                    } else {
                        daysArray.forEach((dayData, idx) => {
                            daysContainer.insertAdjacentHTML('beforeend', createDayElement(monthId, weekId, idx, dayData));
                            const daySection = daysContainer.querySelector(`[data-day-index="${idx}"]`);
                            if (daySection) initRowDragDrop(monthId, weekId, idx, daySection);
                        });
                    }
                }

                // Update "Add Day" button visibility
                const buttonContainer = weekSection.querySelector('.days-container').nextElementSibling;
                let newButtonHtml = '';
                if (daysArray.length < 7) {
                     if (daysArray.length > 0) {
                         newButtonHtml = `<button class="add-day-btn w-full mt-4" data-week-id="${weekId}"><i class="fas fa-plus"></i> Add New Day</button>`;
                     } else {
                         newButtonHtml = `<button class="action-button mt-4 add-first-day-btn" data-week-id="${weekId}"><i class="fas fa-calendar-plus mr-2"></i> Add First Day</button>`;
                     }
                } else {
                     newButtonHtml = '<p class="text-center text-xs text-gray-400 mt-4">Maximum 7 days reached for this week.</p>';
                }
                if (buttonContainer) {
                     buttonContainer.outerHTML = newButtonHtml;
                }

                setSyncStatus("Deleted", "green");
                console.log("Day deleted and re-indexed successfully.");

            } catch (error) {
                console.error("Error deleting day:", error); 
                showCustomAlert("Error deleting day. Please refresh.", "error"); 
                setSyncStatus("Error", "red");
            }
         }
		 
		 
         function confirmDeleteMonth(monthId, monthName) {
             showConfirmationModal(
                 `Delete Month: ${monthName}`, 
                 `Are you sure you want to delete ${monthName}? This action cannot be undone.`, 
                 () => {
                     // ধাপ ১ শেষ। এখন ধাপ ২ চালু করুন।
                     showDeleteMonthSecondStep(monthId, monthName);
                 }
             );
         }
         async function deleteMonth(monthId) {
             if (!currentUser || !userId) return;
             console.log("Attempting to delete month:", monthId);
             setSyncStatus("Syncing...", "yellow");
             
             // --- START: NEW LOGIC ---
             let monthToLoad = null;
             const buttonToDelete = monthNavButtonsContainer.querySelector(`button[data-month-id="${monthId}"]`);
             
             if (buttonToDelete) {
                 // Find the previous button that is a month button (not the "Add Month" button)
                 let prevButton = buttonToDelete.previousElementSibling;
                 while(prevButton && !prevButton.dataset.monthId) {
                     prevButton = prevButton.previousElementSibling;
                 }
                 
                 // Find the next button that is a month button
                 let nextButton = buttonToDelete.nextElementSibling;
                 while(nextButton && !nextButton.dataset.monthId) {
                     nextButton = nextButton.nextElementSibling;
                 }

                 if (prevButton && prevButton.dataset.monthId) {
                     // Prefer loading the previous month
                     monthToLoad = prevButton.dataset.monthId;
                 } else if (nextButton && nextButton.dataset.monthId) {
                     // Otherwise, load the next month
                     monthToLoad = nextButton.dataset.monthId;
                 }
                 // If no neighbor, monthToLoad remains null
             }
             
             // Unsubscribe if we are deleting the active month
             const activeBtn = monthNavButtonsContainer.querySelector('button.active-month');
             if (activeBtn && activeBtn.dataset.monthId === monthId && unsubscribeActiveMonth) { 
                 unsubscribeActiveMonth(); 
                 unsubscribeActiveMonth = null; 
             }
             // --- END: NEW LOGIC ---

             const docRef = doc(db, getUserPlansCollectionPath(), monthId);
             try { 
                 await deleteDoc(docRef); 
                 console.log("Month deleted successfully."); 
                 setSyncStatus("Synced", "green"); 
                 
                 // --- START: NEW LOADING LOGIC ---
                 if (monthToLoad) {
                     // Explicitly load the neighbor month.
                     // The database listener will update the buttons,
                     // but this ensures the correct month is displayed.
                     displayMonthPlan(monthToLoad); 
                 } else {
                     // It was the only month. Clear the display.
                     // The database listener will show the "No plans" message.
                     currentMonthPlanDisplay.innerHTML = '';
                     selectMonthMessage.classList.add('hidden');
                     noPlansMessage.style.display = 'block';
                 }
                 // --- END: NEW LOADING LOGIC ---
                 
             }
             catch (error) { 
                 console.error("Error deleting month:", error); 
                 showCustomAlert("Error deleting month. Please try again."); 
                 setSyncStatus("Error", "red"); 
             }
         }
         function showConfirmationModal(title, message, onConfirm) {
             confirmModalTitle.textContent = title; confirmModalMessage.textContent = message; currentConfirmAction = onConfirm;
             confirmModalConfirmBtn.onclick = () => { if (currentConfirmAction) currentConfirmAction(); closeModal('confirm-modal'); };
             confirmModalCancelBtn.onclick = () => closeModal('confirm-modal');
             // --- STACKING FIX ---
             // Force this modal to the very end of <body> and give it a very
             // high z-index every time it's shown, so it always renders above
             // any other open modal (e.g. the quiz results modal), regardless
             // of DOM order or any nested stacking context.
             document.body.appendChild(confirmModal);
             confirmModal.style.zIndex = '99999';
             confirmModal.style.display = 'block';
         }

       /// Add New Day (UPDATED: Updates Cache Instantly)
        async function addNewDay(monthId, weekId, weekSection) {
            if (!currentUser || !userId) return;
            
            setSyncStatus("Syncing...", "yellow");

            // --- RACE-CONDITION FIX ---
            // Wait for any in-flight story save on this same week document to
            // finish first, so we don't read/act on a days array that's about
            // to be overwritten (or overwrite one that was just written).
            if (window._pendingStorySave) {
                await window._pendingStorySave;
            }
            
            const weekDocRef = doc(db, getUserPlansCollectionPath(), monthId, 'weeks', weekId);
             
            try {
                 const weekDocSnap = await getDoc(weekDocRef);
                 let daysArray = [];
                 
                 if (weekDocSnap.exists()) {
                     daysArray = weekDocSnap.data().days || [];
                 }
                 
                 if (daysArray.length >= 7) { 
                     showCustomAlert("You cannot add more than 7 days to a week."); 
                     setSyncStatus("Synced", "green"); 
                     return; 
                 }

                 let sourceRows = [];

                // Determine Source Data
                 if (daysArray.length > 0) {
                     // CASE 1: Copy from yesterday (Same Week)
                     sourceRows = daysArray[daysArray.length - 1].rows || [];
                 } else {
                     const currentWeekNum = parseInt(weekId.replace('week', '')); 
                     
                     if (currentWeekNum > 1) {
                         // CASE 2: Copy from previous week (Same Month)
                         const prevWeekId = `week${currentWeekNum - 1}`;
                         const prevWeekDocRef = doc(db, getUserPlansCollectionPath(), monthId, 'weeks', prevWeekId);
                         const prevWeekSnap = await getDoc(prevWeekDocRef);
                         if (prevWeekSnap.exists()) {
                             const prevDays = prevWeekSnap.data().days || [];
                             if (prevDays.length > 0) {
                                 sourceRows = prevDays[prevDays.length - 1].rows || [];
                             }
                         }
                     } else {
                         // CASE 3: Copy from Previous Month
                         // We are in Week 1, Day 1 of a new month. Find the previous
                         // month's LAST NON-EMPTY week (it may not be week4 — the user
                         // might have only ever gotten as far as week1/2/3 there), then
                         // copy from that week's last day.
                         try {
                             const parts = monthId.split('-'); // e.g., "2025-11"
                             let y = parseInt(parts[0]);
                             let m = parseInt(parts[1]);
                             
                             // Calculate previous month ID
                             m = m - 1;
                             if (m === 0) { m = 12; y = y - 1; }
                             const prevMonthId = `${y}-${m.toString().padStart(2, '0')}`;
                             
                             // Walk backwards week4 -> week1 and use the first one
                             // that actually has days in it.
                             const candidateWeekIds = ['week4', 'week3', 'week2', 'week1'];
                             for (const candidateWeekId of candidateWeekIds) {
                                 const prevMonthWeekRef = doc(db, getUserPlansCollectionPath(), prevMonthId, 'weeks', candidateWeekId);
                                 const prevMonthWeekSnap = await getDoc(prevMonthWeekRef);

                                 if (prevMonthWeekSnap.exists()) {
                                     const prevMDays = prevMonthWeekSnap.data().days || [];
                                     if (prevMDays.length > 0) {
                                         // Get the last day of that week
                                         sourceRows = prevMDays[prevMDays.length - 1].rows || [];
                                         console.log(`Auto-copied data from previous month: ${prevMonthId} (${candidateWeekId})`);
                                         break; // Found the last non-empty week — stop looking
                                     }
                                 }
                             }
                         } catch(err) {
                             console.log("Could not fetch previous month data, starting fresh.", err);
                         }
                     }
                 }

                 if (sourceRows.length === 0) {
                     sourceRows = [{ subject: '', topic: '', completed: false, comment: '', completionPercentage: null, vocabData: null, story: null }];
                 }

                 const newDayIndex = daysArray.length;
                 const _now = new Date(); const todayISO = `${_now.getFullYear()}-${String(_now.getMonth()+1).padStart(2,"0")}-${String(_now.getDate()).padStart(2,"0")}`;
                 const newDayData = { 
                     dayNumber: newDayIndex + 1, 
                     date: todayISO, 
                     rows: sourceRows.map(row => ({ 
                         subject: row.subject || '', 
                         topic: (row.subject?.toLowerCase() === 'vocabulary') ? null : (row.topic || ''), 
                         completed: false, 
                         comment: row.comment || '', 
                         completionPercentage: row.completionPercentage ?? null, 
                         vocabData: null, 
                         story: null 
                     })) 
                 };
                 
                 // 1. Update Firebase
                 if (weekDocSnap.exists()) {
                     await updateDoc(weekDocRef, { days: arrayUnion(newDayData) });
                 } else {
                     await setDoc(weekDocRef, { days: [newDayData] });
                 }

                 // 2. --- Update Global Cache Instantly (including first day of a new week) ---
                 if (activeWeeksDataCache) {
                     if (!activeWeeksDataCache[weekId]) activeWeeksDataCache[weekId] = { days: [] };
                     if (!activeWeeksDataCache[weekId].days) activeWeeksDataCache[weekId].days = [];
                     activeWeeksDataCache[weekId].days.push(newDayData);
                     window._weeksCache = activeWeeksDataCache;
                     // Keep the universal (all-months) streak cache in sync too
                     if (typeof _mergeMonthIntoAllPlanDaysCache === 'function') _mergeMonthIntoAllPlanDaysCache(monthId, activeWeeksDataCache);
                     console.log("Global cache updated with new day.");
                 }
                 // Refresh the streak/daily-goal widget so the new day's date is reflected immediately
                 if (typeof checkAndUpdateStreak === 'function') checkAndUpdateStreak();
                 // --------------------------------------------
                 
                 console.log("New day added successfully.");
                 
                 // UI Updates
                 const newDayHtml = createDayElement(monthId, weekId, newDayIndex, newDayData);
                 const daysContainer = weekSection.querySelector('.days-container');
                 if (!daysContainer) return;

                 if (newDayIndex === 0) {
                     daysContainer.innerHTML = '';
                 }
                 
                 daysContainer.insertAdjacentHTML('beforeend', newDayHtml);
                 const newDaySectionForDrag = daysContainer.querySelector(`[data-day-index="${newDayIndex}"]`);
                 if (newDaySectionForDrag) initRowDragDrop(monthId, weekId, newDayIndex, newDaySectionForDrag);

                 const totalDays = newDayIndex + 1;
                 const buttonContainer = weekSection.querySelector('.days-container').nextElementSibling;
                 let newButtonHtml = '';
                 if (totalDays < 7) {
                     newButtonHtml = `<button class="add-day-btn w-full mt-4" data-week-id="${weekId}"><i class="fas fa-plus"></i> Add New Day</button>`;
                 } else {
                     newButtonHtml = '<p class="text-center text-xs text-gray-400 mt-4">Maximum 7 days reached for this week.</p>';
                 }
                 if (buttonContainer) {
                     buttonContainer.outerHTML = newButtonHtml;
                 }

                 const newDayElement = daysContainer.querySelector(`[data-day-index="${newDayIndex}"]`);
                 if (newDayElement) {
                     const monthElement = newDayElement.closest('.card[data-month-id]');
                     if (monthElement) {
                        monthElement.querySelectorAll('.day-section:not(.is-collapsed)').forEach(openDay => {
                            openDay.classList.add('is-collapsed');
                        });
                     }
                     newDayElement.classList.remove('is-collapsed');
                     newDayElement.scrollIntoView({ behavior: 'smooth', block: 'center' });
                 }
                 
                 setSyncStatus("Synced", "green");
                 
             } catch (error) { 
                 console.error("Error adding new day:", error); 
                 showCustomAlert("Error adding new day.", "error"); 
                 setSyncStatus("Error", "red"); 
             }
        }
		
		

        // --- Story Modals ---
         async function openEditStoryModal(monthId, weekId, dayIndex, vocabRowIndex) {
             if (!currentUser || !userId) return;
             
             let existingStory = ''; 
             setSyncStatus("Loading...", "blue"); 
             
             try {
                 // --- START: MODIFIED ---
                 const weekDocRef = doc(db, getUserPlansCollectionPath(), monthId, 'weeks', weekId);
                 const weekDocSnap = await getDoc(weekDocRef);
                 // --- END: MODIFIED ---
                 
                 let dayData;
                 
                 if (weekDocSnap.exists()) {
                     dayData = weekDocSnap.data().days?.[dayIndex];
                     
                     if (dayData && dayData.rows && dayData.rows[vocabRowIndex]) {
                         existingStory = dayData.rows[vocabRowIndex].story || ''; 
                     }
                 }
                 
                 setSyncStatus("Synced", "green"); 
                 currentStoryTarget = { monthId, weekId, dayIndex, rowIndex: vocabRowIndex };
                 document.getElementById('story-textarea').value = existingStory; 
                 editStoryModal.style.display = "block";
                 document.getElementById('story-textarea').focus();
                 
             } catch (error) { 
                 console.error("Error fetching/prepping story:", error); 
                 showCustomAlert("Could not open story editor. A database error occurred."); 
                 setSyncStatus("Error", "red"); 
             }
         }
         
		 
		saveStoryBtn.addEventListener('click', () => { 
             if (!currentUser || !userId || !currentStoryTarget) return;
             
             const { monthId, weekId, dayIndex, rowIndex } = currentStoryTarget;
             if (rowIndex === -1) { 
                 showCustomAlert("Error: No associated vocabulary row found."); 
                 return; 
             }
             
             const newStory = document.getElementById('story-textarea').value.trim();
             
             closeModal('edit-story-modal');
             setSyncStatus("Syncing...", "yellow");
             
             const targetToSave = currentStoryTarget; 
             currentStoryTarget = null; 

             // --- RACE-CONDITION FIX ---
             // Track this in-flight story save so a day-save started before this
             // finishes can wait for it, instead of overwriting it (or being
             // overwritten by it) via a stale copy of the days array.
             window._pendingStorySave = (async () => {
                 // --- START: MODIFIED ---
                 const weekDocRef = doc(db, getUserPlansCollectionPath(), targetToSave.monthId, 'weeks', targetToSave.weekId);
                 // --- END: MODIFIED ---
                 
                 try {
                     const weekDocSnap = await getDoc(weekDocRef); 
                     if (!weekDocSnap.exists()) throw new Error("Week document not found.");
                     
                     let daysArray = weekDocSnap.data().days || [];
                     
                     if (daysArray[targetToSave.dayIndex]?.rows?.[targetToSave.rowIndex]) {
                         daysArray[targetToSave.dayIndex].rows[targetToSave.rowIndex].story = newStory || null;
                         
                         // Update the WEEK document
                         await updateDoc(weekDocRef, { days: daysArray });
                         
                         // --- Update local cache so subsequent saves don't overwrite the story ---
                         if (activeWeeksDataCache && activeWeeksDataCache[targetToSave.weekId]) {
                             activeWeeksDataCache[targetToSave.weekId].days = daysArray;
                         }
                         
                         console.log("Story saved successfully in background for row:", targetToSave.rowIndex);
                         setSyncStatus("Synced", "green");
                         showCustomAlert("Story saved!", "success");

                         const daySection = document.querySelector(`[data-month-id="${targetToSave.monthId}"] [data-week-id="${targetToSave.weekId}"] [data-day-index="${targetToSave.dayIndex}"]`);
                         if (daySection && !daySection.classList.contains('editing')) {
                             const tableBody = daySection.querySelector('tbody');
                             if (tableBody) {
                                 const updatedRows = daysArray[targetToSave.dayIndex].rows;
                                 tableBody.innerHTML = updatedRows.map((rowData, rowIndex) =>
                                    createTableRow(targetToSave.monthId, targetToSave.weekId, targetToSave.dayIndex, rowIndex, rowData, false)
                                 ).join('');
                                 tickAllTimers();
                             }
                         }

                     } else { 
                         throw new Error("Target row for story not found."); 
                     }
                 } catch (error) { 
                     console.error("Error saving story in background:", error); 
                     showCustomAlert("Error saving story."); 
                     setSyncStatus("Error", "red"); 
                 } finally {
                     // Clear the flag once this save is done, so future day-saves
                     // don't wait on a story-save that has already finished.
                     window._pendingStorySave = null;
                 }
             })(); 
         });
		 
         async function readStory(monthId, weekId, dayIndex, rowIndex) {
            if (!currentUser || !userId) return;
            const storyModalContent = document.getElementById('story-modal-content');
            storyModalContent.innerHTML = '<p class="text-gray-500 italic">Loading story...</p>';
            storyModal.style.display = "block";

             try {
                 // --- START: MODIFIED ---
                 const weekDocRef = doc(db, getUserPlansCollectionPath(), monthId, 'weeks', weekId);
                 const weekDocSnap = await getDoc(weekDocRef);
                 // --- END: MODIFIED ---
                 
                 if (weekDocSnap.exists()) {
                     const dayData = weekDocSnap.data().days?.[dayIndex];
                     const rowData = dayData?.rows?.[rowIndex];
                     const story = rowData?.story;
                     const vocabData = rowData?.vocabData;

                     if (story) {
                         let highlightedStory = escapeHtml(story);
                         if (vocabData && vocabData.length > 0) {
                             const wordsToHighlight = vocabData
                                 .map(v => v.word?.trim())
                                 .filter(Boolean) 
                                 .sort((a, b) => b.length - a.length); 

                             wordsToHighlight.forEach(word => {
                                 const regex = new RegExp(`\\b(${escapeRegExp(word)})\\b`, 'gi');
                                 highlightedStory = highlightedStory.replace(regex, (match) => {
                                     const surroundingChars = highlightedStory.substring(
                                         Math.max(0, highlightedStory.indexOf(match) - 25),
                                         highlightedStory.indexOf(match) + match.length + 10
                                     );
                                     if (surroundingChars.includes('<span class="highlighted-vocab">')) {
                                         return match; 
                                     }
                                     return `<span class="highlighted-vocab">${match}</span>`;
                                 });
                             });
                         }
                         storyModalContent.innerHTML = highlightedStory.replace(/\n/g, '<br>');

                     } else {
                         storyModalContent.textContent = "No story found for this entry.";
                     }
                 } else {
                     storyModalContent.textContent = "Study plan data not found.";
                 }
             } catch (error) {
                 console.error("Error reading or highlighting story:", error);
                 storyModalContent.textContent = "Could not load or process the story.";
                 showCustomAlert("Could not load story.");
             }
        }

        // Helper function to escape special characters for RegExp
        function escapeRegExp(string) {
          return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); // $& means the whole matched string
        }

        // --- Other Utility functions ---
		function calculateWeeklyProgress(weekData) {
            if (!weekData || !weekData.days || weekData.days.length === 0) return 0;
            let totalPercentageSum = 0; 
            
            weekData.days.forEach(day => {
                day.rows?.forEach(row => {
                    if (row.completed) {
                        const perc = parsePercentage(row.completionPercentage);
                        if (perc !== null && !isNaN(perc)) {
                             totalPercentageSum += perc;
                        }
                    }
                });
            });
             
             // WEEK CALC: (Sum of Day Percents) / 7
             // Example: 7 days of 100% = 700 total. 700 / 7 = 100% Weekly Progress.
            return Math.round(totalPercentageSum / 7);
        }
		
		
		function calculateDailyProgress(dayData) {
            if (!dayData || !dayData.rows || dayData.rows.length === 0) return 0;
            let totalPercentageSum = 0; 
            
            dayData.rows.forEach(row => {
                if (row.completed) {
                    const perc = parsePercentage(row.completionPercentage);
                    if (perc !== null && !isNaN(perc)) {
                         totalPercentageSum += perc;
                    }
                }
            });
             
            // DIRECT SUM: 20 + 30 + 50 = 100%
            // We cap it at 100 just in case
            return Math.min(100, Math.round(totalPercentageSum));
        }
		
		
		function calculateOverallMonthlyProgress(weeksData) {
            if (!weeksData) return 0;
            
            let total = 0;
            total += calculateWeeklyProgress(weeksData.week1);
            total += calculateWeeklyProgress(weeksData.week2);
            total += calculateWeeklyProgress(weeksData.week3);
            total += calculateWeeklyProgress(weeksData.week4);
            
            // Return the average of the 4 weeks
            return Math.round(total / 4);
        }
		
		function findLastProgressTrackers(monthId, monthData, weeksData) {
            if (!weeksData) {
                return { weekly: 0, daily: 0, link: null };
            }

            // --- START: NEW LOGIC ---
            // Try to find the *last completed* day first
            if (monthData && monthData.lastCompletedDay) {
                const { weekId, dayIndex } = monthData.lastCompletedDay;
                const weekData = weeksData[weekId];
                const dayData = weekData?.days?.[dayIndex];

                if (dayData) {
                    // Found it!
                    console.log("Tracker found last *completed* day:", weekId, dayIndex);
                    const weeklyPercent = calculateWeeklyProgress(weekData);
                    const dailyPercent = calculateDailyProgress(dayData);
                    const continueLink = `#day-${monthId}-${weekId}-${dayIndex}`;
                    return { weekly: weeklyPercent, daily: dailyPercent, link: continueLink };
                }
            }
            // --- END: NEW LOGIC ---

            // --- FALLBACK: Original logic (find last *existing* day) ---
            console.log("Tracker falling back to last *existing* day.");
            let lastWeekData = null;
            let lastDayData = null;
            let lastWeekId = null;
            let lastDayIndex = -1;

            for (const weekId of ['week4', 'week3', 'week2', 'week1']) {
                const weekData = weeksData[weekId];
                if (weekData && weekData.days && weekData.days.length > 0) {
                    lastWeekData = weekData;
                    lastWeekId = weekId;
                    lastDayIndex = weekData.days.length - 1;
                    lastDayData = weekData.days[lastDayIndex];
                    break; 
                }
            }

            if (!lastWeekData) {
                return { weekly: 0, daily: 0, link: null };
            }

            const weeklyPercent = calculateWeeklyProgress(lastWeekData);
            const dailyPercent = calculateDailyProgress(lastDayData);
            const continueLink = `#day-${monthId}-${lastWeekId}-${lastDayIndex}`;

            return { weekly: weeklyPercent, daily: dailyPercent, link: continueLink };
        }
        
        function createTrackerHTML(id, label, percentage, colorStart, colorEnd, continueLink = null) {
            // 'label' is "Monthly Progress", "Last Week", "Last Day"
            // 'percentage' is the value
            
            const continueButton = continueLink 
                ? `<a href="${continueLink}" class="tracker-continue-btn">Continue</a>`
                : ''; // No timestamp

            return `
                <div class="circular" 
                     id="${id}"
                     data-percentage="${percentage}" 
                     data-color-start="${colorStart}" 
                     data-color-end="${colorEnd}">
                    
                    <svg>
                        <circle class="bg"></circle>
                        <circle class="progress"></circle>
                        
                        </svg>
                    
                    <div class="end-cap"></div>
                    
                    <div class="inner-text">
                        <div class="tracker-label-small">${label}</div>
                        
                        <div class="tracker-score">0%</div>
                        
                        ${continueButton}
                    </div>
                </div>
            `;
        }

        function animateTrackers(containerElement) {
            // Find trackers *only* within the newly created month element
            const circles = containerElement.querySelectorAll('.circular');

            circles.forEach(circle => {
                const percentage = +circle.dataset.percentage;
                const score = circle.querySelector('.tracker-score'); 
                const progress = circle.querySelector('.progress');
                const cap = circle.querySelector('.end-cap'); // <-- Find the DIV cap
                const startColor = circle.dataset.colorStart;
                const endColor = circle.dataset.colorEnd;

                // --- NEW cap logic ---
                const radius = 65;
                const center = 75;
                cap.style.borderColor = endColor; // Set cap color
                if (percentage === 0) {
                    cap.style.visibility = 'hidden';
                }
                // --- END NEW ---

                // Animate the number and circle
                let current = 0;
                const circumference = 408; // 2 * PI * 65

                // --- Create and apply gradient (Your code is correct) ---
                const gradientId = `grad-${Math.random().toString(36).substring(2, 9)}`;
                const svg = circle.querySelector('svg');
                const oldDefs = svg.querySelector('defs');
                if (oldDefs) oldDefs.remove();
                const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
                const linearGradient = document.createElementNS('http://www.w3.org/2000/svg', 'linearGradient');
                linearGradient.setAttribute('id', gradientId);
                linearGradient.setAttribute('x1', '0%');
                linearGradient.setAttribute('y1', '0%');
                linearGradient.setAttribute('x2', '100%');
                linearGradient.setAttribute('y2', '100%');
                const stop1 = document.createElementNS('http://www.w3.org/2000/svg', 'stop');
                stop1.setAttribute('offset', '0%');
                stop1.setAttribute('stop-color', startColor);
                const stop2 = document.createElementNS('http://www.w3.org/2000/svg', 'stop');
                stop2.setAttribute('offset', '100%');
                stop2.setAttribute('stop-color', endColor);
                linearGradient.appendChild(stop1);
                linearGradient.appendChild(stop2);
                defs.appendChild(linearGradient);
                svg.prepend(defs);
                progress.setAttribute('stroke', `url(#${gradientId})`);
                // --- End gradient ---

                // Clear any existing interval on this element
                if (circle.animationInterval) {
                    clearInterval(circle.animationInterval);
                }
                
                // Start new animation
                const interval = setInterval(() => {
                    if (current >= percentage) {
                        clearInterval(interval);
                        score.textContent = percentage + '%'; 
                        const finalOffset = circumference - (circumference * percentage) / 100;
                        progress.style.strokeDashoffset = finalOffset;
                        
                        // --- SET FINAL CAP POSITION ---
                        const angle = (percentage / 100) * 360;
                        const radians = (angle - 90) * (Math.PI / 180);
                        const x = center + radius * Math.cos(radians);
                        const y = center + radius * Math.sin(radians);
                        cap.style.left = `${x}px`;
                        cap.style.top = `${y}px`;
                        if (percentage > 0) cap.style.visibility = 'visible';

                    } else {
                        current++;
                        const offset = circumference - (circumference * current) / 100;
                        progress.style.strokeDashoffset = offset;
                        score.textContent = current + '%'; 
                        
                        // --- SET LIVE CAP POSITION ---
                        const angle = (current / 100) * 360;
                        const radians = (angle - 90) * (Math.PI / 180);
                        const x = center + radius * Math.cos(radians);
                        const y = center + radius * Math.sin(radians);
                        cap.style.left = `${x}px`;
                        cap.style.top = `${y}px`;
                        if (current > 0) cap.style.visibility = 'visible';
                    }
                }, 20); 
                
                circle.animationInterval = interval; 
            });
        }

       

async function updateDailyProgressUI(monthId, weekId, dayIndex, dayData) {
             if (!currentUser || !userId) return;
             const daySection = document.querySelector(`[data-month-id="${monthId}"] .week-section[data-week-id="${weekId}"] .day-section[data-day-index="${dayIndex}"]`);
             if (!daySection) return;
             
             const progressBarFill = daySection.querySelector('.day-progress-wrapper .progress-bar-fill');
             const progressPercentageSpan = daySection.querySelector('.day-progress-wrapper .progress-percentage');
             if (!progressBarFill || !progressPercentageSpan) return;

             try {
                 let dataToUse = dayData;
                 if (!dataToUse) {
                     console.log(`Daily Progress UI fetching data for day ${dayIndex}...`);
                     const docRef = doc(db, getUserPlansCollectionPath(), monthId); 
                     const docSnap = await getDoc(docRef);
                     if (docSnap.exists()) {
                         dataToUse = docSnap.data().weeks?.[weekId]?.days?.[dayIndex];
                     }
                 }

                 if (dataToUse) {
                    const progress = calculateDailyProgress(dataToUse);
                    progressBarFill.style.width = `${Math.min(progress, 100)}%`;
                    // --- THIS IS THE CHANGE ---
                    // Hide the bar (and cap) if progress is 0
                    progressBarFill.style.opacity = progress > 0 ? '1' : '0';
                    progressPercentageSpan.textContent = `${progress}%`;
                 }
             } catch (error) { console.error("Error fetching data for daily progress UI:", error); }
        }
		
		
		
async function updateWeeklyProgressUI(monthId, weekId, weekData = null) {
             if (!currentUser || !userId) return;
             const weekSection = document.querySelector(`[data-month-id="${monthId}"] .week-section[data-week-id="${weekId}"]`);
             if (!weekSection) return;
             const progressBarFill = weekSection.querySelector('.progress-bar-fill');
             const progressPercentageSpan = weekSection.querySelector('.progress-percentage');

             try {
                 let dataToUse = weekData;
                 if (!dataToUse) {
                     console.log("Progress UI fetching data for week...");
                     // --- START: MODIFIED ---
                     // Fetch from the correct subcollection path
                     const weekDocRef = doc(db, getUserPlansCollectionPath(), monthId, 'weeks', weekId); 
                     const weekDocSnap = await getDoc(weekDocRef);
                     if (weekDocSnap.exists()) {
                         dataToUse = weekDocSnap.data(); // This is the weekData { days: [...] }
                     }
                     // --- END: MODIFIED ---
                 }

                 if (dataToUse) {
                    const progress = calculateWeeklyProgress(dataToUse);
                    progressBarFill.style.width = `${progress}%`;
                    progressBarFill.style.opacity = progress > 0 ? '1' : '0';
                    progressPercentageSpan.textContent = `${progress}%`;
                 }
             } catch (error) { console.error("Error fetching data for progress UI:", error); }
        }
		
        function showVocabMeaning(vocabWordElement) {
             document.querySelectorAll('.vocab-word.active').forEach(v => { if (v !== vocabWordElement) v.classList.remove('active'); });
             vocabWordElement.classList.toggle('active');
        }
        window.closeModal = function(modalId) {
            const modal = document.getElementById(modalId);
            if (!modal) return;

            // --- CHECK BOTH MODALS FOR FULLSCREEN EXIT ---
            if ((modalId === 'mcq-study-modal' || modalId === 'view-mcq-modal') && document.fullscreenElement) {
                if (document.exitFullscreen) document.exitFullscreen();
                else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
                else if (document.msExitFullscreen) document.msExitFullscreen();
            }

            if (modalId === 'add-mcq-modal' && typeof mcqWorkspaceInstance !== 'undefined' && mcqWorkspaceInstance) {
                mcqWorkspaceInstance.abortExtraction();
            }
            
            modal.style.display = "none"; 

            // --- EXISTING QUIZ RESET LOGIC ---
            if (modalId === 'quiz-modal') {
                const resultsScreen = document.getElementById('quiz-results-screen');
                const reviewScreen = document.getElementById('quiz-review-screen');
                
                if (!resultsScreen.classList.contains('hidden') || !reviewScreen.classList.contains('hidden')) {
                    console.log("Resetting quiz modal state to start screen.");
                    resultsScreen.classList.add('hidden');
                    reviewScreen.classList.add('hidden');
                    document.getElementById('quiz-start-screen').classList.remove('hidden');
                    currentQuizQuestions = [];
                    currentVocabData = null;
                    currentMcqData = null;
                }
            }
        }
		window.onclick = function(event) {
             if (event.target.classList.contains('modal')) {
                
                if (event.target.id === 'quiz-modal') {
                    // এটি কুইজ মোডাল, বিশেষ ফাংশনটি কল করুন
                    closeQuizModal();
                
                } else if (event.target.id === 'delete-month-confirm-modal') {
                    // --- START: NEW LOGIC ---
                    // এটি ডিলিট মোডাল। এটি বন্ধ করবেন না। একে ঝাঁকুনি দিন!
                    const modalContent = event.target.querySelector('.modal-content');
                    if (modalContent) {
                        modalContent.classList.add('modal-shake');
                    }
                    // --- END: NEW LOGIC ---
                
                } else {
                    // এটি অন্য কোনো সাধারণ মোডাল, এটি বন্ধ করুন
                    event.target.style.display = "none";
                }
             }
             if (!event.target.closest('.vocab-word')) { document.querySelectorAll('.vocab-word.active').forEach(v => v.classList.remove('active')); }
         }
        function parsePercentage(value) {
            if (value === null || value === undefined) return null; 
            let strVal = String(value).trim(); 
            if (strVal === '') return null;

            // Remove % sign if user typed it
            strVal = strVal.replace('%', '');
            
            // Replace comma with dot for decimals (e.g. 20,5 -> 20.5)
            strVal = strVal.replace(',', '.'); 
            
            const floatVal = parseFloat(strVal);
            
            if (!isNaN(floatVal)) { 
                // DIRECT: Input "20" -> Save "20"
                return parseFloat(floatVal.toFixed(2));
            } 
            
            return null; 
         }
		 
         function setSyncStatus(text, color) {
             if (!syncStatusText) return; syncStatusText.textContent = text;
             syncStatusText.classList.remove('text-emerald-500', 'text-yellow-500', 'text-red-500', 'text-blue-500');
             if (color === 'green') syncStatusText.classList.add('text-emerald-500');
             else if (color === 'yellow') syncStatusText.classList.add('text-yellow-500');
             else if (color === 'red') syncStatusText.classList.add('text-red-500');
             else if (color === 'blue') syncStatusText.classList.add('text-blue-500');
         }
         function showCustomAlert(message, type = "error") {
             console.log(`ALERT (${type}): ${message}`);
             const alertBox = document.createElement('div');
             alertBox.style.cssText = `position:fixed; top:80px; left:50%; transform:translateX(-50%); padding:12px 24px; border-radius:8px; z-index:200; box-shadow:0 4px 12px rgba(0,0,0,0.15); font-size: 0.9rem; font-weight: 500;`;
             if (type === 'success') { alertBox.style.backgroundColor = '#10b981'; alertBox.style.color = 'white'; }
             else { alertBox.style.backgroundColor = '#ef4444'; alertBox.style.color = 'white'; }
             alertBox.textContent = message; document.body.appendChild(alertBox);
             setTimeout(() => { alertBox.remove(); }, 3000);
         }
		

        // --- START: REFACTORED QUIZ FUNCTIONS ---

        /**
         * Shuffles array in place using Fisher-Yates shuffle.
         */
        function shuffleArray(array) {
            for (let i = array.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [array[i], array[j]] = [array[j], array[i]];
            }
            return array;
        }


		
        
        /**
         * Generates a set of MCQ questions as objects to store answers.
         */
        /**
         * NEW: Parses vocab data to separate Bangla meanings and synonyms.
         * Input: [{word: "Albeit", meaning: "যদিও-Although"}]
         * Output: [{word: "Albeit", banglaMeaning: "যদিও", synonym: "Although"}]
         */
        function preProcessVocab(vocabData) {
            return vocabData.map(item => {
                const word = item.word?.trim();
                const meaningStr = item.meaning?.trim() || '';
                
                let banglaMeaning = meaningStr;
                let synonym = null;

                // Check for a hyphen that is not at the very beginning or end
                const hyphenIndex = meaningStr.indexOf('-');
                if (hyphenIndex > 0 && hyphenIndex < meaningStr.length - 1) {
                    banglaMeaning = meaningStr.substring(0, hyphenIndex).trim();
                    synonym = meaningStr.substring(hyphenIndex + 1).trim();
                }
                
                const antonym = item.antonym?.trim() || null;

                return {
                    word: word,
                    banglaMeaning: banglaMeaning,
                    synonym: synonym,
                    antonym: antonym
                };
            });
        }

        /**
         * UPGRADED: Generates varied question types (meaning, synonym, antonym),
         * each with a randomly chosen direction and randomized phrasing template,
         * from a specific list, using a global pool for incorrect options.
         * Total questions produced = vocabs + synonyms available + antonyms available
         * (exactly one question per vocab word, one per available synonym, one per available antonym).
         * @param {Array} questionList - The pre-processed vocab list to generate *questions* from.
         * @param {Object} optionPool - An object { allWords, allBanglaMeanings, allSynonyms, allAntonyms } for *options*.
         */
        // --- Phrasing template banks (picked at random for structural variety) ---
        const QUIZ_TEMPLATES = {
            engToBan: [
                w => `What is the meaning of "${w}"?`,
                w => `Choose the correct Bangla meaning of "${w}":`,
                w => `The word "${w}" means -`
            ],
            banToEng: [
                m => `What is the English word for "${m}"?`,
                m => `Which English word means "${m}"?`,
                m => `Select the English word for the meaning: "${m}"`
            ],
            engToSyn: [
                w => `What is the synonym of "${w}"?`,
                w => `Which word is closest in meaning to "${w}"?`,
                w => `"${w}" is a synonym of -`
            ],
            synToEng: [
                s => `"${s}" is a synonym of which word?`,
                s => `Which word has the same meaning as "${s}"?`,
                s => `Select the word that means the same as "${s}":`
            ],
            engToAnt: [
                w => `What is the antonym of "${w}"?`,
                w => `Which word means the opposite of "${w}"?`,
                w => `"${w}" is the opposite of -`
            ],
            antToEng: [
                a => `"${a}" is the opposite of which word?`,
                a => `Which word is opposite in meaning to "${a}"?`,
                a => `Select the word that is opposite of "${a}":`
            ]
        };

        function pickTemplate(bank, value) {
            const fn = bank[Math.floor(Math.random() * bank.length)];
            return fn(value);
        }

        function buildOptions(correctAnswer, pool, exclude) {
            let wrongOptions = pool.filter(p => p !== correctAnswer && !exclude.includes(p));
            let options = shuffleArray([...new Set(wrongOptions)]).slice(0, 3);
            options.push(correctAnswer);
            return shuffleArray(options);
        }

        function generateQuizData(questionList, optionPool) {
            let questions = [];

            // --- Get helper arrays from the provided option pool ---
            const allWords = optionPool.allWords || [];
            const allBanglaMeanings = optionPool.allBanglaMeanings || [];
            const allSynonyms = optionPool.allSynonyms || [];
            const allAntonyms = optionPool.allAntonyms || [];

            // --- 1. Meaning questions: ONE per vocab word, direction chosen at random ---
            for (const item of questionList) {
                const { word, banglaMeaning } = item;
                if (!word || !banglaMeaning) continue;

                if (Math.random() < 0.5) {
                    // Eng -> Ban
                    questions.push({
                        question: pickTemplate(QUIZ_TEMPLATES.engToBan, word),
                        options: buildOptions(banglaMeaning, allBanglaMeanings, [word]),
                        correctAnswer: banglaMeaning,
                        userAnswer: null,
                        isCorrect: null
                    });
                } else {
                    // Ban -> Eng
                    questions.push({
                        question: pickTemplate(QUIZ_TEMPLATES.banToEng, banglaMeaning),
                        options: buildOptions(word, allWords, [banglaMeaning]),
                        correctAnswer: word,
                        userAnswer: null,
                        isCorrect: null
                    });
                }
            }

            // --- 2. Synonym questions: ONE per available synonym, direction chosen at random ---
            for (const item of questionList) {
                const { word, synonym } = item;
                if (!synonym) continue;

                if (Math.random() < 0.5) {
                    // Eng -> Synonym
                    let synOptionsPool = allSynonyms.length >= 3 ? allSynonyms : [...allSynonyms, ...allWords];
                    questions.push({
                        question: pickTemplate(QUIZ_TEMPLATES.engToSyn, word),
                        options: buildOptions(synonym, synOptionsPool, [word]),
                        correctAnswer: synonym,
                        userAnswer: null,
                        isCorrect: null
                    });
                } else {
                    // Synonym -> Eng (reverse: answer is the original word)
                    questions.push({
                        question: pickTemplate(QUIZ_TEMPLATES.synToEng, synonym),
                        options: buildOptions(word, allWords, [synonym]),
                        correctAnswer: word,
                        userAnswer: null,
                        isCorrect: null
                    });
                }
            }

            // --- 3. Antonym questions: ONE per available antonym, direction chosen at random ---
            for (const item of questionList) {
                const { word, antonym } = item;
                if (!antonym) continue;

                if (Math.random() < 0.5) {
                    // Eng -> Antonym
                    let antOptionsPool = allAntonyms.length >= 3 ? allAntonyms : [...allAntonyms, ...allWords];
                    questions.push({
                        question: pickTemplate(QUIZ_TEMPLATES.engToAnt, word),
                        options: buildOptions(antonym, antOptionsPool, [word]),
                        correctAnswer: antonym,
                        userAnswer: null,
                        isCorrect: null
                    });
                } else {
                    // Antonym -> Eng (reverse: answer is the original word)
                    questions.push({
                        question: pickTemplate(QUIZ_TEMPLATES.antToEng, antonym),
                        options: buildOptions(word, allWords, [antonym]),
                        correctAnswer: word,
                        userAnswer: null,
                        isCorrect: null
                    });
                }
            }

            currentSerialQuestions = questions.map(q => ({ ...q }));
            // --- 4. Final shuffle ---
            return (quizSettings.shuffleQuestions !== false) ? shuffleArray(questions) : questions;
        }

        
		// --- HELPER: Conditional Option Shuffling with v2 Rich HTML Lockstep ---
        function getProcessedOptionBundle(mcq, allowShuffle = true) {
            const rawOptions = Array.isArray(mcq?.options) ? mcq.options.slice() : [];
            const rawOptionsHtml = Array.isArray(mcq?.optionsHtml) ? mcq.optionsHtml.slice() : [];
            const origCorrectIdx = getCanonicalCorrectIndex(mcq);

            if (rawOptions.length <= 1) {
                return {
                    options: rawOptions,
                    optionsHtml: rawOptionsHtml.length ? rawOptionsHtml : rawOptions.slice(),
                    correctIndex: origCorrectIdx
                };
            }

            const restrictedPhrases = [
                // English
                "Both", "All of the above", "None of the above", "a & b", "b and c", "c and d", "none", "all", "All",
                // Bengali - Both/All
                "উভয়", "উভয়ই", "দুটিই", "উপরের সব", "উপরের সবগুলো", "সবগুলো",
                // Bengali - None
                "কোনোটিই নয়", "কোনোটিই না", "কোনোটি নয়", "কোনোটি না",
                // Bengali - Combinations (e.g., "K and Kh")
                "ক ও খ", "খ ও গ", "ক ও গ"
            ];

            const shouldShuffle = allowShuffle && !rawOptions.some(opt => {
                const plain = htmlToPlainText(opt).toLowerCase();
                return restrictedPhrases.some(phrase => plain.includes(phrase.toLowerCase()));
            });

            const indices = rawOptions.map((_, i) => i);
            const orderedIndices = shouldShuffle ? shuffleArray(indices) : indices;

            const options = orderedIndices.map(i => rawOptions[i]);
            const optionsHtml = orderedIndices.map(i =>
                (rawOptionsHtml[i] !== undefined && rawOptionsHtml[i] !== null && rawOptionsHtml[i] !== '')
                    ? rawOptionsHtml[i]
                    : rawOptions[i]
            );

            let newCorrectIndex = -1;
            if (origCorrectIdx !== -1) {
                newCorrectIndex = orderedIndices.indexOf(origCorrectIdx);
            } else if (mcq?.correctAnswer) {
                newCorrectIndex = options.findIndex((o, idx) => isOptionCorrect({ ...mcq, options, optionsHtml }, idx, o));
            }

            return { options, optionsHtml, correctIndex: newCorrectIndex };
        }

        function cloneQuizQuestionWithProcessedOptions(mcq, allowShuffle = true) {
            const base = normalizeMcqItem(mcq || {});
            const bundle = getProcessedOptionBundle(base, allowShuffle);
            return {
                ...base,
                options: bundle.options,
                optionsText: bundle.options,
                optionsHtml: bundle.optionsHtml,
                correctIndex: bundle.correctIndex,
                correctAnswer: bundle.correctIndex !== -1 ? bundle.options[bundle.correctIndex] : base.correctAnswer,
                correctAnswerHtml: bundle.correctIndex !== -1 ? bundle.optionsHtml[bundle.correctIndex] : base.correctAnswerHtml,
                userAnswer: null,
                userAnswerIndex: null,
                isCorrect: null
            };
        }

        function getProcessedOptions(originalOptions) {
            return getProcessedOptionBundle({ options: originalOptions }).options;
        }
		
		/**
         * Resets state and starts the quiz game.
         */
        function runQuizGame() {
            // --- FIX: Generate vocab questions if not yet built ---
            if ((!currentQuizQuestions || currentQuizQuestions.length === 0) && currentVocabData && currentVocabData.length > 0 && currentOptionPool) {
                currentQuizQuestions = generateQuizData(currentVocabData, currentOptionPool);
            }
            // -----------------------------------------------------

            // --- Reset & Shuffle Questions AND Options for Start/Retry ---
            if (currentSerialQuestions && currentSerialQuestions.length > 0 && !isWeaknessTest) {
                const freshList = currentSerialQuestions.map(q => cloneQuizQuestionWithProcessedOptions(q));
                currentQuizQuestions = (quizSettings.shuffleQuestions !== false)
                    ? shuffleArray(freshList)
                    : freshList;
            } else if (currentQuizQuestions && currentQuizQuestions.length > 0) {
                currentQuizQuestions.forEach(q => {
                    // 1. Reset Answer State
                    q.userAnswer = null;
                    q.userAnswerIndex = null;
                    q.isCorrect = null;
                    
                    // 2. RESHUFFLE OPTIONS IN LOCKSTEP WITH optionsHtml & correctIndex
                    if (q.options) {
                        const bundle = getProcessedOptionBundle(q);
                        q.options = bundle.options;
                        q.optionsHtml = bundle.optionsHtml;
                        q.correctIndex = bundle.correctIndex;
                    }
                });

                // 3. Shuffle only if shuffleQuestions is ON
                if (quizSettings.shuffleQuestions !== false) {
                    currentQuizQuestions = shuffleArray(currentQuizQuestions);
                }
            }
            // ------------------------------------------------

            currentQuizQuestionIndex = 0;
            currentQuizScore = 0; 
			
			currentQuizQuestionIndex = 0;
            currentQuizScore = 0; 
            
            // --- NEW: Reset Skipped State ---
            isCatchingUpSkipped = false;
            skippedQueue = [];
            skippedQueueIndex = 0;
            if(quizSkippedPromptScreen) {
                quizSkippedPromptScreen.classList.add('hidden');
                quizSkippedPromptScreen.style.display = 'none';
            }
			
            // 1. Hide ALL other screens to prevent overlaps
            quizStartScreen.classList.add('hidden');
            quizStartScreen.style.display = 'none';
            
            // --- FIX: Explicitly hide Results & Review screens ---
            quizResultsScreen.classList.add('hidden');
            quizResultsScreen.style.display = 'none';
            
            if(typeof quizReviewScreen !== 'undefined') {
                quizReviewScreen.classList.add('hidden');
                quizReviewScreen.style.display = 'none';
            }
            // -----------------------------------------------------

            // 2. Show Main Game Screen
            quizMainScreen.classList.remove('hidden');
            quizMainScreen.style.display = 'block';

            const topicNameEl = document.getElementById('quiz-topic-name');
            if (topicNameEl && window.currentQuizSubjectInfo) {
                const { subjectName, topicDetail } = window.currentQuizSubjectInfo;
                topicNameEl.textContent = `${subjectName || 'Quiz'} - ${topicDetail || 'General'}`;
            }

            // Reset Counters
            const liveCorrect = document.getElementById('quiz-live-correct');
            const liveWrong = document.getElementById('quiz-live-wrong');
            const liveSkipped = document.getElementById('quiz-live-skipped');
            const liveAnswered = document.getElementById('quiz-live-answered');
            const progressBar = document.getElementById('quiz-progress-bar');
            const quizScoreEl = document.getElementById('quiz-score'); 
            
            const badgeCorrect = document.getElementById('badge-correct');
            const badgeWrong = document.getElementById('badge-wrong');
            const badgeAnswered = document.getElementById('badge-answered');

            if(liveCorrect) liveCorrect.textContent = '0';
            if(liveWrong) liveWrong.textContent = '0';
            if(liveSkipped) liveSkipped.textContent = '0';
            if(liveAnswered) liveAnswered.textContent = '0';
            if(progressBar) progressBar.style.width = '0%';
            if(quizScoreEl) quizScoreEl.textContent = 'Score: 0.00'; 
            
            // --- NEW: Toggle display based on strict mode ---
            if (quizSettings.showAnswersInstantly) {
                // Normal Mode
                if (quizScoreEl) quizScoreEl.style.display = 'block';
                if (badgeCorrect) badgeCorrect.style.display = 'flex';
                if (badgeWrong) badgeWrong.style.display = 'flex';
                if (badgeAnswered) badgeAnswered.style.display = 'none';
            } else {
                // Strict Mode (Hide hints, just show answered & skipped)
                if (quizScoreEl) quizScoreEl.style.display = 'none';
                if (badgeCorrect) badgeCorrect.style.display = 'none';
                if (badgeWrong) badgeWrong.style.display = 'none';
                if (badgeAnswered) badgeAnswered.style.display = 'flex';
            }
            
            quizRestartBtn.onclick = () => confirmUnsavedResultBeforeAction(runQuizGame);
            
            const totalQuestions = currentQuizQuestions.length;
            
            // --- NEW TIMING LOGIC (EDITABLE SETTINGS) ---
            const totalTimeInSeconds = totalQuestions * quizSettings.timePerQuestion;
            // ------------------------

            startTimer(totalTimeInSeconds); 
            
            loadQuizQuestion();
            
            quizQuestionArea.classList.remove('slide-in-right', 'slide-in-left');
        }
		
		
		
		function startTimer(totalSeconds) {
            if (quizTimerInterval) clearInterval(quizTimerInterval); // Clear any old timer
            quizStartTime = Date.now(); // <-- এই লাইনটি কুইজ শুরুর সময় সেভ করবে

            quizTotalSeconds = totalSeconds; 
            quizRemainingSeconds = totalSeconds; 
            let remaining = totalSeconds;
            
            const timerEl = document.getElementById('quiz-timer');
            
            timerEl.textContent = formatTime(remaining); // Show initial time
            timerEl.style.color = ''; // Respect light/dark theme CSS color

            quizTimerInterval = setInterval(() => {
                remaining--;
                quizRemainingSeconds = remaining; // <-- ADDED: Update global remaining time
                timerEl.textContent = formatTime(remaining);
                
                // Make timer red in the last 10 seconds
                if (remaining <= 10 && remaining > 0) {
                    timerEl.style.color = '#ef4444'; // red-500
                }
                
                // TIME'S UP!
                if (remaining <= 0) {
                    clearInterval(quizTimerInterval);
                    timerEl.textContent = "Time's Up!";
                    showCustomAlert("Time's up! Showing your results.", "error");
                    showQuizResults(); // Auto-submit the quiz
                }
            }, 1000);
        }
		
        
        /**
         * Displays the current question and options. (UPDATED: Persists Explanation)
         */
        function loadQuizQuestion() {
            quizOptionsContainer.innerHTML = '';
            
            // 1. Remove any existing note from previous render
            const oldNote = document.getElementById('quiz-instant-note');
            if (oldNote) oldNote.remove();
            
            const q = currentQuizQuestions[currentQuizQuestionIndex];
            
            quizQuestionNumber.textContent = `Question ${currentQuizQuestionIndex + 1}/${currentQuizQuestions.length}`;
            
            // --- Update Progress Bar ---
            const progressBar = document.getElementById('quiz-progress-bar');
            if(progressBar) {
                const percent = ((currentQuizQuestionIndex + 1) / currentQuizQuestions.length) * 100;
                progressBar.style.width = `${percent}%`;
            }
            // ---------------------------

            quizQuestionText.innerHTML = renderMcqFieldHtml(q, 'question');

            // --- Button State Logic ---
            quizNextBtn.disabled = (q.userAnswer === null);
            quizSkipBtn.hidden = (q.userAnswer !== null);
            
            // MODIFIED: Use visibility instead of hidden to keep the layout structure
            // This ensures 'Next' stays on the right even if it's the only visible button
            if (currentQuizQuestionIndex === 0) {
                quizPrevBtn.classList.remove('hidden'); // Ensure display is not none
                quizPrevBtn.style.visibility = 'hidden'; // Make invisible but keep space
            } else {
                quizPrevBtn.classList.remove('hidden');
                quizPrevBtn.style.visibility = 'visible';
            }

            // --- OPTIMIZED RENDERING ---
            const fragment = new DocumentFragment();

            (q.options || []).forEach((option, optIdx) => {
                const button = document.createElement('button');
                button.type = 'button';
                button.innerHTML = renderMcqFieldHtml(q, 'option', optIdx);
                button.className = "quiz-option-btn";
                button.dataset.optIdx = String(optIdx);
                
                if (banglaRegex.test(htmlToPlainText(option))) {
                    button.classList.add('quiz-option-bangla');
                }

                if (q.userAnswer !== null) {
                    // Question answered: Lock buttons & Show colors
                    button.disabled = true;
                    const isRightOpt = isOptionCorrect(q, optIdx, option);
                    const isPickedOpt = (typeof q.userAnswerIndex === 'number' && q.userAnswerIndex >= 0)
                        ? (optIdx === q.userAnswerIndex)
                        : (option === q.userAnswer);

                    if (quizSettings.showAnswersInstantly) {
                        if (isRightOpt) {
                            button.classList.add('correct');
                        } else if (isPickedOpt) {
                            button.classList.add('incorrect');
                        }
                    } else {
                        if (isPickedOpt) {
                            button.classList.add('selected-neutral');
                        }
                    }
                } else {
                    // New question: Add click listener
                    button.onclick = () => selectQuizAnswer(button, option, optIdx);
                }
                fragment.appendChild(button);
            });

            quizOptionsContainer.appendChild(fragment);

            // --- FIX: RE-RENDER NOTE IF ALREADY ANSWERED ---
            const noteSource = q.noteHtml || q.note || q.explanationHtml || q.explanation;
            if (q.userAnswer !== null && noteSource && quizSettings.showAnswersInstantly) {
                const noteDiv = document.createElement('div');
                noteDiv.id = 'quiz-instant-note';
                noteDiv.className = 'mt-4 p-3 bg-blue-50 text-blue-800 rounded border border-blue-200 text-sm explanation-text';
                noteDiv.innerHTML = `<span class="font-bold"><i class="fas fa-info-circle mr-1"></i> Explanation:</span> ${renderMcqFieldHtml(q, (q.noteHtml || q.note) ? 'note' : 'explanation')}`;
                
                // Insert after the options container
                quizOptionsContainer.parentNode.insertBefore(noteDiv, quizOptionsContainer.nextSibling);
            }
            // ----------------------------------------------
        }
		
       /**
         * Handles the user's answer selection. (UPDATED: Instant 100ms Advance)
         */
        function selectQuizAnswer(selectedButton, selectedOption, selectedIdx = null) {
            const q = currentQuizQuestions[currentQuizQuestionIndex];
            
            // Do nothing if already answered
            if (q.userAnswer !== null) return;

            const optIdx = (typeof selectedIdx === 'number' && selectedIdx >= 0)
                ? selectedIdx
                : Number(selectedButton?.dataset?.optIdx ?? -1);

            // Store the answer
            q.userAnswer = selectedOption;
            q.userAnswerIndex = optIdx >= 0 ? optIdx : null;
            const isCorrect = isUserSelectionCorrect(q, selectedOption, q.userAnswerIndex);
            q.isCorrect = isCorrect;
            
            // Apply scoring & Update Counters
            if (isCorrect) {
                currentQuizScore += 1;
                const liveCorrect = document.getElementById('quiz-live-correct');
                if(liveCorrect) liveCorrect.textContent = parseInt(liveCorrect.textContent || '0') + 1;
            } else {
                currentQuizScore -= quizSettings.negativeMark;
                const liveWrong = document.getElementById('quiz-live-wrong');
                if(liveWrong) liveWrong.textContent = parseInt(liveWrong.textContent || '0') + 1;
            }
            
            // --- NEW: Increment Answered counter for strict mode ---
            const liveAnswered = document.getElementById('quiz-live-answered');
            if(liveAnswered) liveAnswered.textContent = parseInt(liveAnswered.textContent || '0') + 1;
            
            quizScoreEl.textContent = `Score: ${currentQuizScore.toFixed(2)}`;

            // Apply visual feedback to buttons
            Array.from(quizOptionsContainer.children).forEach(btn => {
                btn.disabled = true;
                const btnIdx = Number(btn.dataset.optIdx ?? -1);
                const btnOpt = btnIdx >= 0 ? q.options?.[btnIdx] : btn.textContent;
                const isRightBtn = isOptionCorrect(q, btnIdx, btnOpt);
                const isPickedBtn = (optIdx >= 0) ? (btnIdx === optIdx) : (btn === selectedButton);

                if (quizSettings.showAnswersInstantly) {
                    if (isRightBtn) {
                        btn.classList.add('correct');
                    } else if (isPickedBtn) {
                        btn.classList.add('incorrect');
                    }
                } else {
                    if (isPickedBtn) {
                        btn.classList.add('selected-neutral');
                    }
                }
            });

            // --- SHOW NOTE IMMEDIATELY (CORRECT OR WRONG) ---
            const noteSource = q.noteHtml || q.note || q.explanationHtml || q.explanation;
            if (noteSource && quizSettings.showAnswersInstantly) {
                // Remove old note just in case
                const oldNote = document.getElementById('quiz-instant-note');
                if (oldNote) oldNote.remove();

                const noteDiv = document.createElement('div');
                noteDiv.id = 'quiz-instant-note';
                noteDiv.className = 'mt-4 p-3 bg-blue-50 text-blue-800 rounded border border-blue-200 text-sm animate-fade-in explanation-text';
                noteDiv.innerHTML = `<span class="font-bold"><i class="fas fa-info-circle mr-1"></i> Explanation:</span> ${renderMcqFieldHtml(q, (q.noteHtml || q.note) ? 'note' : 'explanation')}`;
                
                quizOptionsContainer.parentNode.insertBefore(noteDiv, quizOptionsContainer.nextSibling);
            }
            // ---------------------------------------------------------
            
            // Enable "Next" button immediately so user can proceed manually
            quizNextBtn.disabled = false;
            quizSkipBtn.hidden = true;

            // Auto-advance Logic (INSTANT)
            if (!quizSettings.showAnswersInstantly || isCorrect) {
                setTimeout(() => {
                    advanceQuiz(); // <-- Now handles skipped logic automatically
                }, 0); 
            }
        }
		
		
        function showQuizResults() {
			if (quizTimerInterval) clearInterval(quizTimerInterval);
            const quizEndTime = Date.now(); 
            
            // --- FIX FOR OVERLAPPING SCREENS ---
            const startScreen = document.getElementById('quiz-start-screen');
            const mainScreen = document.getElementById('quiz-main-screen');
            const resultsScreen = document.getElementById('quiz-results-screen');
            const reviewScreen = document.getElementById('quiz-review-screen');

            if (startScreen) {
                startScreen.classList.add('hidden');
                startScreen.style.setProperty('display', 'none', 'important'); 
            }
            if (mainScreen) {
                mainScreen.classList.add('hidden');
                mainScreen.style.display = 'none';
            }
            if (reviewScreen) {
                reviewScreen.classList.add('hidden');
                reviewScreen.style.display = 'none';
            }
            if (quizSkippedPromptScreen) {
                quizSkippedPromptScreen.classList.add('hidden');
                quizSkippedPromptScreen.style.display = 'none';
            }
            if (resultsScreen) {
                resultsScreen.classList.remove('hidden');
                resultsScreen.style.display = ''; 
            }
			
			
			
            // --- STATS CALCULATIONS ---
            const totalQuestions = currentQuizQuestions.length;
            let correctCount = 0;
            let wrongCount = 0;
            let notAnsweredCount = 0;

            currentQuizQuestions.forEach(q => {
                if (q.isCorrect === true) {
                    correctCount++;
                } else if (q.isCorrect === false) {
                    wrongCount++;
                } else {
                    notAnsweredCount++;
                }
            });

            const answeredCount = correctCount + wrongCount;
            const correctScore = correctCount * 1;
            const wrongScore = wrongCount * -quizSettings.negativeMark;
            const finalScore = correctScore + wrongScore;
            const percentage = (totalQuestions > 0) ? (Math.max(0, finalScore) / totalQuestions) * 100 : 0;
            const timeTakenInSeconds = Math.round((quizEndTime - quizStartTime) / 1000);
            
			// --- CAPTURE RESULT DATA ---
            const quizType = currentMcqData ? 'MCQ' : 'Vocab';
            
            const subjectInfo = window.currentQuizSubjectInfo || { subjectName: quizType, topicDetail: 'Quiz' };
            const { subjectName, topicDetail } = subjectInfo;

            let baseTopicName = ''; 
            let topicLink = null; 

            // --- BUG FIX: SAFE TOPIC NAME GENERATION ---
            try {
                if (currentMcqTarget) { 
                    const { quizType: mcqAggregatedType, monthId, weekId, dayIndex } = currentMcqTarget;
                    
                    if (mcqAggregatedType === 'day' || (dayIndex !== null && dayIndex !== undefined && weekId)) {
                        const dayEl = document.querySelector(`#day-${monthId}-${weekId}-${dayIndex} h4`);
                        const dayNum = dayEl ? dayEl.textContent : `Day ${parseInt(dayIndex) + 1}`;
                        // Added safe check for weekId
                        const wStr = weekId ? weekId.replace('week', 'W') : 'W?';
                        baseTopicName = `${dayNum}, ${wStr}, ${monthId}`;
                        topicLink = `#day-${monthId}-${weekId}-${dayIndex}`; 
                    } else if (mcqAggregatedType === 'week') {
                        baseTopicName = `${weekId.replace('week', 'Week ')}, ${monthId}`;
                        topicLink = `#mcq-quiz-center`; 
                    } else if (mcqAggregatedType === 'month') {
                        baseTopicName = `${monthId} (All)`;
                        topicLink = `#mcq-quiz-center`; 
                    } else {
                        // Fallback for Study Mode / Aggregated (where weekId might be undefined)
                        if (currentMcqTarget.description) {
                            baseTopicName = currentMcqTarget.description;
                        } else if (weekId) {
                            // It has a weekId, try to format it
                            const dayEl = document.querySelector(`#day-${monthId}-${weekId}-${dayIndex} h4`);
                            const dayNum = dayEl ? dayEl.textContent : `Day ${parseInt(dayIndex) + 1}`;
                            baseTopicName = `${dayNum}, ${weekId.replace('week', 'W')}, ${monthId}`;
                            topicLink = `#day-${monthId}-${weekId}-${dayIndex}`;
                        } else {
                            baseTopicName = "Custom Quiz";
                        }
                    }
                } else if (window.currentQuizSourceInfo) { 
                    const { monthId, weekId, dayIndex, rowIndex } = window.currentQuizSourceInfo;
                    
                    if (dayIndex !== undefined && rowIndex !== undefined) {
                        const dayEl = document.querySelector(`#day-${monthId}-${weekId}-${dayIndex} h4`);
                        const dayNum = dayEl ? dayEl.textContent : `Day ${parseInt(dayIndex) + 1}`;
                        const wStr = weekId ? weekId.replace('week', 'W') : 'W?';
                        baseTopicName = `${dayNum}, ${wStr}, ${monthId}`;
                        topicLink = `#day-${monthId}-${weekId}-${dayIndex}`;
                    } else if (weekId) { 
                        baseTopicName = `${weekId.replace('week', 'Week ')}, ${monthId}`;
                        topicLink = `#vocab-quiz-center`;
                    }
                }
            } catch (e) {
                console.warn("Error generating topic name, using fallback.", e);
                baseTopicName = "Unknown Topic";
            }
            
            const finalTopicName = `${subjectName} - ${baseTopicName}`; 
            
            // Create Deep Copy for Review
            const questionsSnapshot = JSON.parse(JSON.stringify(currentQuizQuestions));

            currentQuizResultData = {
                quizType: quizType,
                topicName: finalTopicName,
                subjectName: subjectName,
                topicDetail: topicDetail,
                topicLink: topicLink, 
                saveTimestamp: null, 
                correctCount: correctCount,
                wrongCount: wrongCount,
                notAnsweredCount: notAnsweredCount,
                answeredCount: answeredCount,
                correctScore: correctScore,
                wrongScore: wrongScore,
                finalScore: finalScore,
				isWeakness: isWeaknessTest,
                totalQuestions: totalQuestions,
                percentage: parseFloat(percentage.toFixed(1)),
                timeTakenInSeconds: timeTakenInSeconds,
                questions: questionsSnapshot 
            };
            isQuizResultSaved = false;
			
            if(saveBtn) {
                if (isGuestMode) {
                    saveBtn.style.display = 'none'; 
                } else {
                    saveBtn.style.display = 'inline-flex'; 
                    saveBtn.disabled = false; 
                    saveBtn.innerHTML = `<i class="fas fa-save mr-2"></i>Save`;
                }
            }
			
            // --- UPDATE UI TEXT ---
            document.getElementById('summary-answered-count').textContent = answeredCount;
            document.getElementById('summary-correct-count').textContent = correctCount;
            document.getElementById('summary-correct-score').textContent = `+${correctScore.toFixed(2)}`;
            document.getElementById('summary-wrong-count').textContent = wrongCount;
            document.getElementById('summary-wrong-score').textContent = wrongScore.toFixed(2);
            document.getElementById('summary-not-answered-count').textContent = notAnsweredCount;
            document.getElementById('summary-not-answered-score').textContent = `0.00`;
            document.getElementById('summary-final-score').textContent = finalScore.toFixed(2);
            document.getElementById('summary-percentage').textContent = `${percentage.toFixed(1)}%`;
            document.getElementById('summary-time-taken').textContent = formatTime(timeTakenInSeconds);
            
            // MODIFIED: Show review if Wrong OR Skipped
            if (wrongCount > 0 || notAnsweredCount > 0) {
                quizReviewBtn.style.display = 'inline-flex';
            } else {
                quizReviewBtn.style.display = 'none';
            }
        }
		
		
        // --- START: NEW QUIZ ADVANCE & END LOGIC ---
        function handleQuizEnd() {
            const skippedCount = currentQuizQuestions.filter(q => q.userAnswer === null).length;
            
            if (skippedCount > 0) {
                // Show Prompt
                document.getElementById('skipped-prompt-count').textContent = skippedCount;
                document.getElementById('skipped-prompt-btn-count').textContent = skippedCount;
                
                quizMainScreen.classList.add('hidden');
                quizMainScreen.style.display = 'none';
                
                quizSkippedPromptScreen.classList.remove('hidden');
                quizSkippedPromptScreen.style.display = 'block';
            } else {
                showQuizResults();
            }
        }

        function advanceQuiz() {
            if (isCatchingUpSkipped) {
                skippedQueueIndex++;
                if (skippedQueueIndex < skippedQueue.length) {
                    currentQuizQuestionIndex = skippedQueue[skippedQueueIndex];
                    loadQuizQuestion();
                    quizQuestionArea.classList.add('slide-in-right');
                } else {
                    handleQuizEnd(); // Check if any remain skipped
                }
            } else {
                if (currentQuizQuestionIndex < currentQuizQuestions.length - 1) {
                    currentQuizQuestionIndex++;
                    loadQuizQuestion();
                    quizQuestionArea.classList.add('slide-in-right');
                } else {
                    handleQuizEnd();
                }
            }
        }

        if (skippedPromptSubmitBtn) {
            skippedPromptSubmitBtn.addEventListener('click', () => {
                quizSkippedPromptScreen.classList.add('hidden');
                quizSkippedPromptScreen.style.display = 'none';
                showQuizResults(); // Submit anyway
            });
        }

        if (skippedPromptAnswerBtn) {
            skippedPromptAnswerBtn.addEventListener('click', () => {
                // Build queue of skipped indices
                skippedQueue = [];
                currentQuizQuestions.forEach((q, i) => {
                    if (q.userAnswer === null) skippedQueue.push(i);
                });
                
                skippedQueueIndex = 0;
                isCatchingUpSkipped = true;
                currentQuizQuestionIndex = skippedQueue[skippedQueueIndex];
                
                quizSkippedPromptScreen.classList.add('hidden');
                quizSkippedPromptScreen.style.display = 'none';
                
                quizMainScreen.classList.remove('hidden');
                quizMainScreen.style.display = 'block';
                
                loadQuizQuestion();
                quizQuestionArea.classList.add('slide-in-right');
            });
        }

        quizNextBtn.addEventListener('click', advanceQuiz);

        quizSkipBtn.addEventListener('click', () => {
            const liveSkipped = document.getElementById('quiz-live-skipped');
            if(liveSkipped) liveSkipped.textContent = parseInt(liveSkipped.textContent || '0') + 1;
            advanceQuiz();
        });
            
        quizPrevBtn.addEventListener('click', () => {
            if (isCatchingUpSkipped) {
                if (skippedQueueIndex > 0) {
                    skippedQueueIndex--;
                    currentQuizQuestionIndex = skippedQueue[skippedQueueIndex];
                    loadQuizQuestion();
                    quizQuestionArea.classList.add('slide-in-left');
                }
            } else {
                if (currentQuizQuestionIndex > 0) {
                    currentQuizQuestionIndex--;
                    loadQuizQuestion();
                    quizQuestionArea.classList.add('slide-in-left');
                }
            }
        });
        // --- END: NEW QUIZ ADVANCE & END LOGIC ---

        // --- START: NEW REVIEW SCREEN LOGIC ---
        
        // 1. Button on Results Page: "Review Wrong"
        quizReviewBtn.addEventListener('click', () => {
            confirmUnsavedResultBeforeAction(() => {
                isReviewingSavedResult = false;
                showReviewScreen();
            });
        });
        
        // 2. Button on Review Page: "Back to Results" (FIXED)
        const oldBackBtn = document.getElementById('quiz-back-to-results-btn');
        if (oldBackBtn) {
            // Remove old listeners by cloning the button
            const newBackBtn = oldBackBtn.cloneNode(true);
            oldBackBtn.parentNode.replaceChild(newBackBtn, oldBackBtn);

            // Attach the new, clean listener
            newBackBtn.addEventListener('click', () => {
                const quizReviewScreen = document.getElementById('quiz-review-screen');
                const quizResultsScreen = document.getElementById('quiz-results-screen');
                const savedResultModal = document.getElementById('view-saved-result-modal');
                
                // Always hide review screen first
                if(quizReviewScreen) {
                    quizReviewScreen.classList.add('hidden');
                    quizReviewScreen.style.display = 'none'; // Ensure inline style is hidden
                }
                
                if (isReviewingSavedResult) {
                    // Case A: Go back to the Saved Result Modal
                    closeModal('quiz-modal'); 
                    if(savedResultModal) savedResultModal.style.display = 'block'; 
                } else {
                    // Case B: Go back to the Live Quiz Result Screen
                    if(quizResultsScreen) {
                        quizResultsScreen.classList.remove('hidden');
                        quizResultsScreen.style.display = ''; // Clear the 'none' override
                    }
                }
            });
        }
		
		
        function showReviewScreen() {
            // ... (keep the force hide/show logic at the top) ...
            const resultsScreen = document.getElementById('quiz-results-screen');
            const reviewScreen = document.getElementById('quiz-review-screen');
            resultsScreen.classList.add('hidden'); resultsScreen.style.display = 'none';
            reviewScreen.classList.remove('hidden'); reviewScreen.style.display = '';

            quizReviewContent.innerHTML = '';
            
            // MODIFIED: Include Wrong (false) AND Skipped (null)
            const wrongAnswers = currentQuizQuestions.filter(q => q.isCorrect !== true);
            
            if (wrongAnswers.length === 0) {
                quizReviewContent.innerHTML = '<p class="text-center text-gray-500 italic py-10">You got all questions correct!</p>';
                return;
            }
            
            let html = '';
            wrongAnswers.forEach(q => {
                let feedbackHtml = '';
                const hasDefinedAnswer = getCanonicalCorrectIndex(q) !== -1 || Boolean(q.correctAnswer);

                const optionsHtml = (q.options || []).map((option, optIdx) => {
                    let className = 'review-option';
                    const isRight = hasDefinedAnswer && isOptionCorrect(q, optIdx, option);
                    const isPicked = (typeof q.userAnswerIndex === 'number' && q.userAnswerIndex >= 0)
                        ? (optIdx === q.userAnswerIndex)
                        : (q.userAnswer !== null && q.userAnswer !== undefined && option === q.userAnswer);

                    if (isRight) className += ' correct';
                    else if (isPicked) className += ' incorrect';
                    return `<div class="${className}">${renderMcqFieldHtml(q, 'option', optIdx)}</div>`;
                }).join('');

                if (hasDefinedAnswer) {
                    feedbackHtml = `<div class="review-options">${optionsHtml}</div>`;
                } else {
                    const expHtml = (q.explanationHtml || q.explanation)
                        ? renderMcqFieldHtml(q, 'explanation')
                        : 'No correct answer defined';
                    feedbackHtml = `
                    <div class="review-options">${optionsHtml}</div>
                    <div class="mt-2 text-sm text-amber-600 font-semibold p-2 bg-amber-50 rounded border border-amber-200 explanation-text">
                        <i class="fas fa-info-circle mr-1"></i> Note: ${expHtml}
                    </div>`;
                }

                // --- NEW: ADD NOTE TO REVIEW ---
                let reviewNoteHtml = '';
                if (q.noteHtml || q.note) {
                    reviewNoteHtml = `<div class="mt-2 text-sm text-blue-600 bg-blue-50 p-2 rounded explanation-text"><i class="fas fa-info-circle mr-1"></i> ${renderMcqFieldHtml(q, 'note')}</div>`;
                } else if (hasDefinedAnswer && (q.explanationHtml || q.explanation)) {
                    reviewNoteHtml = `<div class="mt-2 text-sm text-blue-600 bg-blue-50 p-2 rounded explanation-text"><i class="fas fa-info-circle mr-1"></i> ${renderMcqFieldHtml(q, 'explanation')}</div>`;
                }
                // -------------------------------

                html += `
                <div class="review-item">
                    <div class="review-question">${renderMcqFieldHtml(q, 'question')}</div>
                    ${feedbackHtml}
                    ${reviewNoteHtml}
                </div>`;
            });
            
            quizReviewContent.innerHTML = html;
        }
		
        // --- END: NEW REVIEW SCREEN LOGIC ---
		
		// --- START: ADD THIS NEW FUNCTION ---
        /**
         * Shows the new 3-button quiz confirmation modal
         */
        function showQuizConfirmationModal() {
            const modal = document.getElementById('quiz-confirm-modal');
            const quitBtn = document.getElementById('quiz-confirm-quit');
            const submitBtn = document.getElementById('quiz-confirm-submit');
            const continueBtn = document.getElementById('quiz-confirm-continue');

            modal.style.display = 'block';

            // 1. "Quit" Button (Gray)
            // Quits the quiz, closes both modals
            quitBtn.onclick = () => {
				if (quizTimerInterval) clearInterval(quizTimerInterval);
                modal.style.display = 'none';
                closeModal('quiz-modal'); // Close the main quiz modal
            };

            // 2. "Submit Test" Button (Green)
            // Quits the quiz, closes both modals, and shows results
            submitBtn.onclick = () => {
                modal.style.display = 'none';
                
                showQuizResults(); // Jump straight to the results page
            };

            // 3. "Continue" Button (Blue)
            // Closes only the warning modal, resumes the quiz
            continueBtn.onclick = () => {
                modal.style.display = 'none'; // Just close this warning
            };
        }
        // --- END: ADD THIS NEW FUNCTION ---
		
		
        /**
         * Req 4: Same "unsaved result" warning used when closing the quiz
         * modal, reused before "Review Wrong" / "Try Again" so unsaved
         * results can't be silently lost (Try Again overwrites them by
         * restarting the quiz).
         */
        function confirmUnsavedResultBeforeAction(actionFn) {
            if (!isGuestMode && !isQuizResultSaved) {
                showConfirmationModal(
                    "Discard Results?",
                    "You haven't saved your result yet. Are you sure you want to continue? This data will be lost.",
                    () => {
                        actionFn();
                    }
                );
            } else {
                actionFn();
            }
        }

        /**
         * Checks if a quiz is in progress OR if results are unsaved before closing.
         */
        window.closeQuizModal = function() {
            const mainScreen = document.getElementById('quiz-main-screen');
            const reviewScreen = document.getElementById('quiz-review-screen');
            const resultsScreen = document.getElementById('quiz-results-screen');
            
            const isQuizInProgress = !mainScreen.classList.contains('hidden');
            const isReviewing = !reviewScreen.classList.contains('hidden');
            const isResultsShowing = !resultsScreen.classList.contains('hidden');
            const isPromptShowing = quizSkippedPromptScreen && !quizSkippedPromptScreen.classList.contains('hidden');

            if (isQuizInProgress || isPromptShowing) {
                // Case 1: Quiz is actively running. Show the 3-button modal.
                showQuizConfirmationModal();
                
            } else if (isResultsShowing || isReviewing) {
                // Case 2: On Results OR Review screen. Check if saved.
                if (!isGuestMode && !isQuizResultSaved) {
                    // Result NOT saved: Ask to discard
                    showConfirmationModal(
                        "Discard Results?",
                        "You haven't saved your result yet. Are you sure you want to close? This data will be lost.",
                        () => {
                            // User clicked "Yes/Confirm" -> Close the modal
                            closeModal('quiz-modal');
                        }
                    );
                } else {
                    // Result IS saved (or Guest mode): Close immediately
                    closeModal('quiz-modal');
                }
                
            } else {
                // Case 3: On Start screen or others. Close immediately.
                closeModal('quiz-modal');
            }
        }
		
		
        // --- START: NEW QUIZ CENTER LOGIC ---

        const quizCenterModal = document.getElementById('quiz-center-modal');
        const quizCenterContent = document.getElementById('quiz-center-content');

        // 1. Add listener to the "Test Yourself" button
        document.getElementById('show-quiz-center-btn').addEventListener('click', () => {
            openQuizCenter();
        });

        // 2. Function to open and populate the Quiz Center
        async function openQuizCenter() {
            quizCenterModal.style.display = "block";
            quizCenterContent.innerHTML = '<p class="text-center text-gray-500 italic py-5">Loading available quizzes...</p>';
            
            try {
                const plansCollectionPath = getUserPlansCollectionPath();
                const q = query(collection(db, plansCollectionPath), orderBy(documentId(), "asc"));
                const querySnapshot = await getDocs(q); // Gets all MONTHS
                
                let quizButtonsHtml = '';
                let quizzesFound = 0;

                for (const docSnap of querySnapshot.docs) { // Loop 1: Months
                    const monthId = docSnap.id;
                    const monthData = docSnap.data();
                    const monthName = monthData.monthName || monthId;

                    // --- START: MODIFIED ---
                    // Fetch the weeks subcollection for this month
                    const weeksCollectionRef = collection(db, docSnap.ref.path, 'weeks');
                    const weeksQuerySnapshot = await getDocs(weeksCollectionRef); // Gets all WEEKS
                    // --- END: MODIFIED ---

                    for (const weekDocSnap of weeksQuerySnapshot.docs) { // Loop 2: Actual weeks
                        const weekId = weekDocSnap.id;
                        const weekData = weekDocSnap.data(); // This is { days: [...] }

                        if (!weekData || !weekData.days) continue;

                        // Aggregate all vocab from this week
                        let weekVocab = [];
                        for (const day of weekData.days) {
                            for (const row of day.rows) {
                                if (row.subject?.toLowerCase() === 'vocabulary' && row.vocabData) {
                                    weekVocab.push(...row.vocabData);
                                }
                            }
                        }

                        // Only create a button if there are enough words
                        if (weekVocab.length >= 4) {
                            quizzesFound++;
                            const weekTitle = weekId.replace('week', 'Week ');
                            quizButtonsHtml += `<button class="quiz-week-btn" data-month-id="${monthId}" data-week-id="${weekId}">
                                ${weekTitle} - ${monthName} (${weekVocab.length} words)
                            </button>`;
                        }
                    }
                }

                if (quizzesFound === 0) {
                    quizCenterContent.innerHTML = '<p class="text-center text-gray-500 italic py-5">No weekly quizzes available. Add at least 4 vocab words to any week to start.</p>';
                } else {
                    quizCenterContent.innerHTML = quizButtonsHtml;
                }

            } catch (error) {
                console.error("Error loading quizzes:", error);
                quizCenterContent.innerHTML = '<p class="text-center text-red-500 py-5">Could not load quizzes. Please try again.</p>';
            }
        }
		
		// 4. Function to start a week-long quiz (FIXED OVERLAP)
        async function startWeekQuiz(monthId, weekId) {
			isWeaknessTest = false;
            quizTitle.textContent = 'Vocabulary Quiz';
            window.currentQuizSourceInfo = { monthId, weekId };
			window.currentQuizSubjectInfo = { subjectName: "Vocabulary", topicDetail: "Weekly Vocabulary" };
            closeModal('quiz-center-modal');
			
            // --- START: FIX FOR OVERLAPPING SCREENS ---
            quizModal.style.display = "block";
            
            // Force hide Main, Results, and Review screens
            quizMainScreen.classList.add('hidden');
            quizMainScreen.style.display = 'none';
            
            quizResultsScreen.classList.add('hidden');
            quizResultsScreen.style.display = 'none'; // This prevents the result window from showing
            
            quizReviewScreen.classList.add('hidden');
            quizReviewScreen.style.display = 'none';

            // Show Start Screen
            quizStartScreen.classList.remove('hidden');
            quizStartScreen.style.display = '';
            // --- END: FIX FOR OVERLAPPING SCREENS ---
            
            quizStartMessage.textContent = "Loading week's vocabulary...";
            quizStartBtn.classList.add('hidden');
            document.getElementById('quiz-total-time-warning').style.display = 'none';

            try {
                // --- START: MODIFIED ---
                const weekDocRef = doc(db, getUserPlansCollectionPath(), monthId, 'weeks', weekId);
                const weekDocSnap = await getDoc(weekDocRef);
                if (!weekDocSnap.exists()) throw new Error("Week document not found.");

                const weekData = weekDocSnap.data();
                // --- END: MODIFIED ---
                
                if (!weekData || !weekData.days) throw new Error("Week data not found.");
                
                let allWeekVocab = [];
                for (const day of weekData.days) {
                    for (const row of day.rows) {
                        if (row.subject?.toLowerCase() === 'vocabulary' && row.vocabData) {
                            allWeekVocab.push(...row.vocabData);
                        }
                    }
                }
                if (allWeekVocab.length < 4) {
                    quizStartMessage.textContent = "You need at least 4 vocabulary words to start a quiz.";
                    return;
                }

                const questionList = preProcessVocab(allWeekVocab);
                currentVocabData = questionList; 
                currentMcqData = null;

                quizStartMessage.textContent = "Loading global vocabulary pool...";
                let optionPool = await getGlobalVocabPool(monthId, weekId, null);

                if (optionPool.allWords.length < 4) {
                    console.warn("No previous vocab found. Using current week's vocab as option pool.");
                    optionPool = {
                        allWords: questionList.map(v => v.word),
                        allBanglaMeanings: questionList.map(v => v.banglaMeaning),
                        allSynonyms: questionList.map(v => v.synonym).filter(Boolean),
                        allAntonyms: questionList.map(v => v.antonym).filter(Boolean)
                    };
                } else {
                    if (!optionPool.allAntonyms) optionPool.allAntonyms = [];
                    questionList.forEach(v => {
                        if(v.word) optionPool.allWords.push(v.word);
                        if(v.banglaMeaning) optionPool.allBanglaMeanings.push(v.banglaMeaning);
                        if (v.synonym) optionPool.allSynonyms.push(v.synonym);
                        if (v.antonym) optionPool.allAntonyms.push(v.antonym);
                    });
                }
                
                currentOptionPool = optionPool; 
                currentQuizQuestions = []; 
                
                const totalQuestions = questionList.length + questionList.filter(v => v.synonym).length + questionList.filter(v => v.antonym).length;
                const totalTimeInSeconds = totalQuestions * quizSettings.timePerQuestion;
                
                const warningP = document.getElementById('quiz-total-time-warning');
                document.getElementById('display-total-time').textContent = formatTime(totalTimeInSeconds);
                warningP.style.display = 'block';

                quizStartMessage.textContent = `Ready to test yourself on ${allWeekVocab.length} words from this week's vocab?`;
				window._pendingQuizQuestionCount = totalQuestions;
				updateQuizStartScreenUI(); // <--- Add this
                quizStartBtn.classList.remove('hidden');
                
                const newStartBtn = quizStartBtn.cloneNode(true);
                quizStartBtn.parentNode.replaceChild(newStartBtn, quizStartBtn);
                newStartBtn.addEventListener('click', runQuizGame);
                quizStartBtn = newStartBtn; 
                
            } catch (error) {
                console.error("Error loading week quiz data:", error);
                quizStartMessage.textContent = "Could not load week quiz data. Please try again.";
            }
        }
		
		
        // 3. Add a global click listener for the new week buttons
        quizCenterContent.addEventListener('click', (e) => {
            const button = e.target.closest('.quiz-week-btn');
            if (button) {
                const { monthId, weekId } = button.dataset;
                startWeekQuiz(monthId, weekId);
            }
        });

        // 4. Function to start a week-long quiz
        // UPGRADED: Generates questions first to set timer
        

        // --- END: NEW QUIZ CENTER LOGIC ---
		
		// --- START: NEW MCQ FEATURE LOGIC ---

        const addMcqModal = document.getElementById('add-mcq-modal');
        const viewMcqModal = document.getElementById('view-mcq-modal');
        const viewMcqContent = document.getElementById('view-mcq-content');

        let mcqWorkspaceInstance = null;

        function getRowMcqElements(target) {
            if (!target) return { daySection: null, row: null, button: null };
            const { monthId, weekId, dayIndex, rowIndex } = target;
            const daySection = document.querySelector(`[data-month-id="${monthId}"] [data-week-id="${weekId}"] [data-day-index="${dayIndex}"]`);
            const row = daySection ? daySection.querySelector(`tr[data-row-index="${rowIndex}"]`) : null;
            const button = row ? row.querySelector('.add-row-mcq-btn') : null;
            return { daySection, row, button };
        }

        function getMcqWorkspace() {
            if (mcqWorkspaceInstance) return mcqWorkspaceInstance;
            const mountEl = document.getElementById('mcq-import-workspace-mount');
            if (!mountEl) return null;

            mcqWorkspaceInstance = new McqImportWorkspace(mountEl, {
                onConfirmSave: (finalItems) => {
                    if (!currentMcqTarget) return;
                    const storedItems = toStorageMcqList(finalItems);
                    if (storedItems.length === 0) {
                        showCustomAlert("No MCQs found! Please check the format and try again.", "error");
                        return;
                    }

                    const { daySection, button } = getRowMcqElements(currentMcqTarget);
                    closeModal('add-mcq-modal');

                    if (button) {
                        button.dataset.tempMcq = JSON.stringify(storedItems);
                        button.innerHTML = `<i class="fas fa-pencil-alt mr-1"></i> Edit Qs (${storedItems.length})`;
                        button.classList.add('bg-emerald-100', 'text-emerald-700');
                        showCustomAlert(`${storedItems.length} MCQs attached to row! (Click 'Save Day' to confirm)`, "success");

                        if (daySection && daySection.autosaveHandler) {
                            daySection.dispatchEvent(new Event('input'));
                        }
                    } else {
                        showCustomAlert("Error: Could not find row to update.", "error");
                    }

                    currentMcqTarget = null;
                },
                onDeleteAll: () => {
                    if (!currentMcqTarget) return;
                    const targetCopy = { ...currentMcqTarget };

                    showConfirmationModal(
                        "Delete All MCQs",
                        "Are you sure you want to delete all MCQs for this row?",
                        () => {
                            const { daySection, button } = getRowMcqElements(targetCopy);
                            closeModal('add-mcq-modal');

                            if (button) {
                                button.dataset.tempMcq = '[]';
                                button.innerHTML = `<i class="fas fa-plus mr-1"></i> Add Qs`;
                                button.classList.remove('bg-emerald-100', 'text-emerald-700');
                                showCustomAlert("All MCQs removed. Click 'Save Day' to confirm.", "success");

                                if (daySection && daySection.autosaveHandler) {
                                    daySection.dispatchEvent(new Event('input'));
                                }
                            }
                            currentMcqTarget = null;
                        }
                    );
                },
                onCancel: () => {
                    closeModal('add-mcq-modal');
                    currentMcqTarget = null;
                },
                onAlert: (message, type) => {
                    showCustomAlert(message, type);
                }
            });

            return mcqWorkspaceInstance;
        }

       // 1. "Add/Edit MCQ" Button Handler (Mounted Multi-Format Import Workspace)
        async function openAddMcqModal(monthId, weekId, dayIndex, rowIndex) {
            currentMcqTarget = { monthId, weekId, dayIndex, rowIndex };
            const workspace = getMcqWorkspace();
            const { button } = getRowMcqElements(currentMcqTarget);

            let existingMcqs = [];

            // A. Check for LOCAL temporary data
            if (button && button.dataset.tempMcq) {
                try {
                    const localData = JSON.parse(button.dataset.tempMcq);
                    if (Array.isArray(localData)) {
                        existingMcqs = localData;
                    }
                } catch (e) {
                    console.warn("Could not parse tempMcq JSON:", e);
                }
            }
            // B. Check DATABASE if no local data
            else if (db && getUserPlansCollectionPath()) {
                setSyncStatus("Loading...", "blue");
                try {
                    const weekDocRef = doc(db, getUserPlansCollectionPath(), monthId, 'weeks', weekId);
                    const weekDocSnap = await getDoc(weekDocRef);
                    if (weekDocSnap.exists()) {
                        const mcqData = weekDocSnap.data().days?.[dayIndex]?.rows?.[rowIndex]?.mcqData;
                        if (Array.isArray(mcqData) && mcqData.length > 0) {
                            existingMcqs = mcqData;
                        }
                    }
                    setSyncStatus("Synced", "green");
                } catch (error) {
                    console.error("Error fetching MCQ data:", error);
                    setSyncStatus("Error", "red");
                }
            }

            if (workspace) {
                workspace.loadExistingRowMcqs(existingMcqs, '');
            }

            if (addMcqModal) {
                addMcqModal.style.display = 'block';
            }
        }

     // 3. ✨ Backwards-Compatible Parser Entrypoint (Delegates to Universal Engine)
    function parseMcqText(text) {
        return parsePlainTextMcqs(text || '').items;
    }

	// --- SHARED PROGRESSIVE STUDY CARD RENDERER ---
function buildStudyCardHtml(mcq, index, includeUserWrong = false) {
    const correctIndex = getCanonicalCorrectIndex(mcq);
    const correctLabel = (correctIndex !== -1) ? getOptionLabel(correctIndex, mcq.question) : '?';
    const hasCorrect = correctIndex !== -1 || Boolean(mcq.correctAnswer || mcq.correctAnswerHtml);

    let answerHtml = '';
    if (hasCorrect) {
        const correctBodyHtml = (correctIndex !== -1)
            ? renderMcqFieldHtml(mcq, 'option', correctIndex)
            : renderMcqFieldHtml(mcq, 'correctAnswer');
        answerHtml = `
            <div class="inline-flex items-center w-full sm:w-auto bg-emerald-100 border border-emerald-300 rounded-lg px-4 py-2 shadow-sm answer-card-bg">
                <div class="flex-shrink-0 bg-emerald-200 rounded-full p-1 mr-3 text-emerald-700 answer-icon-bg"><i class="fas fa-check text-xs"></i></div>
                <div class="font-semibold text-emerald-900 text-sm answer-text">Correct: <span class="text-emerald-800 answer-label">${correctLabel}. ${correctBodyHtml}</span></div>
            </div>`;
    } else {
        const fallbackExp = (mcq.explanationHtml || mcq.explanation)
            ? renderMcqFieldHtml(mcq, 'explanation')
            : "No Answer Defined";
        answerHtml = `
            <div class="inline-flex items-center w-full sm:w-auto bg-amber-100 border border-amber-300 rounded-lg px-4 py-2 shadow-sm">
                <div class="flex-shrink-0 bg-amber-200 rounded-full p-1 mr-3 text-amber-700"><i class="fas fa-exclamation text-xs"></i></div>
                <div class="font-semibold text-amber-900 text-sm answer-text">Note: <span class="text-amber-800">${fallbackExp}</span></div>
            </div>`;
    }

    let noteHtml = '';
    if (mcq.noteHtml || mcq.note || (hasCorrect && (mcq.explanationHtml || mcq.explanation))) {
        const fieldName = (mcq.noteHtml || mcq.note) ? 'note' : 'explanation';
        noteHtml = `
            <div class="mt-3 p-3 bg-blue-50 border border-blue-200 rounded text-sm text-blue-800 explanation-text">
                <span class="font-bold"><i class="fas fa-info-circle mr-1"></i> Explanation:</span> ${renderMcqFieldHtml(mcq, fieldName)}
            </div>`;
    }

    let userWrongLabel = '';
    if (includeUserWrong && mcq.userAnswer && !isUserSelectionCorrect(mcq, mcq.userAnswer, mcq.userAnswerIndex)) {
        const wrongIndex = (typeof mcq.userAnswerIndex === 'number' && mcq.userAnswerIndex >= 0)
            ? mcq.userAnswerIndex
            : (mcq.options || []).indexOf(mcq.userAnswer);
        const wrongOptLabel = (wrongIndex !== -1) ? getOptionLabel(wrongIndex, mcq.question) : '';
        const wrongBodyHtml = (wrongIndex !== -1)
            ? renderMcqFieldHtml(mcq, 'option', wrongIndex)
            : renderRichHtmlString(mcq.userAnswer, { inlineOnly: true });
        userWrongLabel = `<div class="text-xs text-red-600 font-bold mb-1"><i class="fas fa-times-circle mr-1"></i> You selected: ${wrongOptLabel ? wrongOptLabel + '. ' : ''}${wrongBodyHtml}</div>`;
    }

    return `
        <div class="study-card">
            <div class="study-question text-gray-900 font-medium">
                <span class="text-indigo-600 font-bold mr-1">${index + 1}.</span>${renderMcqFieldHtml(mcq, 'question')}
            </div>
            <div class="study-options">
                ${(mcq.options || []).map((opt, i) => `
                    <div class="study-opt text-gray-900"><span class="font-bold text-black mr-2 cc-opt-label">${getOptionLabel(i, mcq.question)}.</span>${renderMcqFieldHtml(mcq, 'option', i)}</div>
                `).join('')}
            </div>
            <div class="mt-4 pt-2 border-t border-dashed border-gray-200">
                ${userWrongLabel}
                ${answerHtml}
                ${noteHtml}
            </div>
        </div>
    `;
}

function renderMcqsProgressively(containerEl, mcqs, options = {}) {
    if (!containerEl) return;
    if (containerEl._ccBatchObserver) {
        containerEl._ccBatchObserver.disconnect();
        containerEl._ccBatchObserver = null;
    }

    const { includeUserWrong = false, initialBatch = 25, chunkBatch = 30 } = options;
    const total = Array.isArray(mcqs) ? mcqs.length : 0;
    if (total === 0) {
        containerEl.innerHTML = '<div class="text-center py-10 text-gray-500">No questions found.</div>';
        return;
    }

    let renderedCount = Math.min(initialBatch, total);
    let initialHtml = '';
    for (let i = 0; i < renderedCount; i++) {
        initialHtml += buildStudyCardHtml(mcqs[i], i, includeUserWrong);
    }

    containerEl.innerHTML = initialHtml;

    if (renderedCount >= total) {
        return;
    }

    const footerEl = document.createElement('div');
    footerEl.className = 'cc-batch-footer';
    containerEl.appendChild(footerEl);

    const appendRange = (countToAdd) => {
        if (renderedCount >= total) return;
        const end = Math.min(total, renderedCount + countToAdd);
        let chunkHtml = '';
        for (let i = renderedCount; i < end; i++) {
            chunkHtml += buildStudyCardHtml(mcqs[i], i, includeUserWrong);
        }
        renderedCount = end;
        footerEl.insertAdjacentHTML('beforebegin', chunkHtml);
        updateFooter();
    };

    const updateFooter = () => {
        const remaining = total - renderedCount;
        if (remaining <= 0) {
            if (containerEl._ccBatchObserver) {
                containerEl._ccBatchObserver.disconnect();
                containerEl._ccBatchObserver = null;
            }
            footerEl.remove();
            return;
        }
        const nextCount = Math.min(chunkBatch, remaining);
        footerEl.innerHTML = `
            <span>Loaded <strong>${renderedCount}</strong> of <strong>${total}</strong> questions (${remaining} remaining)</span>
            <div class="flex flex-wrap gap-2">
                <button type="button" class="action-button action-button-secondary text-xs cc-batch-next-btn">Load Next ${nextCount}</button>
                <button type="button" class="action-button text-xs cc-batch-all-btn">Show All (${total})</button>
            </div>
        `;
        footerEl.querySelector('.cc-batch-next-btn')?.addEventListener('click', () => appendRange(chunkBatch));
        footerEl.querySelector('.cc-batch-all-btn')?.addEventListener('click', () => appendRange(total - renderedCount));
    };

    updateFooter();

    if (typeof IntersectionObserver === 'function') {
        const observer = new IntersectionObserver((entries) => {
            if (entries.some((e) => e.isIntersecting)) {
                appendRange(chunkBatch);
            }
        }, { root: containerEl, rootMargin: '320px 0px' });
        observer.observe(footerEl);
        containerEl._ccBatchObserver = observer;
    }
}

	// --- NEW HELPER: Shared Render Logic for View MCQ Modal ---
function renderViewMcqUI(mcqData, mainTitleText, subTitleText, subjectName) {
    const viewMcqContent = document.getElementById('view-mcq-content');
    const subtitle = document.getElementById('view-mcq-subtitle');
    const modal = document.getElementById('view-mcq-modal');
    const modalTitle = modal.querySelector('h3');

    // 1. Set Global State for features (Print, Copy, Test)
    currentViewMcqData = {
        title: `${mainTitleText} - ${subTitleText}`,
        mcqs: mcqData,
        subject: subjectName
    };

    // 2. Update Header
    if (modalTitle) modalTitle.textContent = mainTitleText;
    if (subtitle) subtitle.textContent = subTitleText;

    // 3. Render Content progressively for instant modal open & smooth scroll
    if (!mcqData || mcqData.length < 1) {
        viewMcqContent.innerHTML = '<div class="text-center py-10 text-gray-500">No questions found.</div>';
        return;
    }

    renderMcqsProgressively(viewMcqContent, mcqData, { includeUserWrong: true });

    // Apply settings immediately (Font size CSS var, Dark mode)
    if (typeof applySettingsToDom === 'function') applySettingsToDom();

    modal.style.display = 'block';
}


// 4. "View MCQ" Button Handler (UPDATED: Uses Helper)
async function openViewMcqModal(monthId, weekId, dayIndex, rowIndex) {
    const viewMcqContent = document.getElementById('view-mcq-content');
    const modal = document.getElementById('view-mcq-modal');
    
    viewMcqContent.innerHTML = getCardSkeleton();
    modal.style.display = 'block';

    try {
        const weekDocRef = doc(db, getUserPlansCollectionPath(), monthId, 'weeks', weekId);
        const weekDocSnap = await getDoc(weekDocRef);
        if (!weekDocSnap.exists()) throw new Error("Week document not found.");

        const dayData = weekDocSnap.data().days?.[dayIndex];
        if (!dayData) throw new Error("Day data not found.");

        let mcqData = [];
        let mainTitleText = `Day-${dayData.dayNumber} MCQs`;
        let subTitleText = "";
        let subjectName = "Quick Test";

        if (rowIndex !== null) {
            // Single Row
            const row = dayData.rows?.[rowIndex];
            mcqData = row?.mcqData || [];
            subTitleText = `${row?.subject || "No Subject"} | ${row?.topic || "No Topic"}`;
            subjectName = row?.subject;
        } else {
            // All Day
            mcqData = dayData.rows?.reduce((acc, row) => {
                if (row.mcqData) acc.push(...row.mcqData);
                return acc;
            }, []) || [];
            subTitleText = "All Questions";
            
            const subjects = new Set(dayData.rows?.filter(r => r.mcqData?.length > 0).map(r => r.subject));
            subjectName = (subjects.size === 1) ? [...subjects][0] : "Aggregated";
        }

        // Call the new helper
        renderViewMcqUI(mcqData, mainTitleText, subTitleText, subjectName);

    } catch (error) {
        console.error("Error loading MCQs:", error);
        viewMcqContent.innerHTML = '<p class="text-center text-red-500 py-10">Could not load MCQs.</p>';
        currentViewMcqData = null;
    }
}

	
		/**
         * Fetches all vocab from all days *before* the specified date.
         * @param {string} currentMonthId - The month ID (e.g., "2025-10")
         * @param {string} currentWeekId - The week ID (e.g., "week2")
         * @param {number | null} currentDayIndex - The day index (e.g., 0) OR null if it's a week quiz.
         */
        async function getGlobalVocabPool(currentMonthId, currentWeekId, currentDayIndex = null) {
            const allWords = new Set();
            const allBanglaMeanings = new Set();
            const allSynonyms = new Set();
            const allAntonyms = new Set();

            try {
                const plansCollectionPath = getUserPlansCollectionPath();
                const q = query(collection(db, plansCollectionPath), orderBy(documentId(), "asc"));
                const querySnapshot = await getDocs(q);

                for (const docSnap of querySnapshot.docs) {
                    const monthId = docSnap.id;
                    if (monthId > currentMonthId) break; 
                    
                    // --- START: MODIFIED ---
                    const weeksCollectionRef = collection(db, docSnap.ref.path, 'weeks');
                    const weeksQuerySnapshot = await getDocs(weeksCollectionRef);
                    // --- END: MODIFIED ---

                    const weekIds = ['week1', 'week2', 'week3', 'week4'].sort(); // Ensure correct order

                    for (const weekId of weekIds) {
                        if (monthId === currentMonthId && weekId > currentWeekId) break; 

                        if (currentDayIndex === null && monthId === currentMonthId && weekId === currentWeekId) break;

                        // Get the week doc from our query snapshot
                        const weekDoc = weeksQuerySnapshot.docs.find(d => d.id === weekId);
                        if (!weekDoc) continue;
                        
                        const weekData = weekDoc.data();
                        if (!weekData || !weekData.days) continue;

                        for (let dayIndex = 0; dayIndex < weekData.days.length; dayIndex++) {
                            if (currentDayIndex !== null && monthId === currentMonthId && weekId === currentWeekId && dayIndex >= currentDayIndex) break;

                            const day = weekData.days[dayIndex];
                            for (const row of day.rows) {
                                if (row.subject?.toLowerCase() === 'vocabulary' && row.vocabData) {
                                    const processedVocab = preProcessVocab(row.vocabData);
                                    processedVocab.forEach(v => {
                                        if (v.word) allWords.add(v.word);
                                        if (v.banglaMeaning) allBanglaMeanings.add(v.banglaMeaning);
                                        if (v.synonym) allSynonyms.add(v.synonym);
                                        if (v.antonym) allAntonyms.add(v.antonym);
                                    });
                                }
                            }
                        }
                    }
                }
            } catch (error) {
                console.error("Error building global vocab pool:", error);
            }

            return {
                allWords: [...allWords],
                allBanglaMeanings: [...allBanglaMeanings],
                allSynonyms: [...allSynonyms],
                allAntonyms: [...allAntonyms]
            };
        }
		
		// --- START: Req 2 - Vocab row "Quiz" button chooser ---
        /**
         * Handles clicks on a vocab row's "Quiz" button.
         * If the row also has custom MCQs saved, ask the user whether they
         * want the Vocab Quiz or the MCQs. Otherwise, behave exactly as before.
         */
        async function handleVocabQuizButtonClick(monthId, weekId, dayIndex, rowIndex) {
            try {
                const weekDocRef = doc(db, getUserPlansCollectionPath(), monthId, 'weeks', weekId);
                const weekDocSnap = await getDoc(weekDocRef);
                if (!weekDocSnap.exists()) throw new Error("Week document not found.");

                const rowData = weekDocSnap.data().days?.[dayIndex]?.rows?.[rowIndex];
                if (!rowData) throw new Error("Row data not found.");

                const hasMcqs = rowData.mcqData && rowData.mcqData.length > 0;

                if (hasMcqs) {
                    openVocabQuizChoiceModal(monthId, weekId, dayIndex, rowIndex);
                } else {
                    // No MCQs on this row: function exactly as before.
                    startQuiz(monthId, weekId, dayIndex, rowIndex);
                }
            } catch (error) {
                console.error("Error checking row data for quiz button:", error);
                // Fail safe: fall back to the original vocab quiz behavior.
                startQuiz(monthId, weekId, dayIndex, rowIndex);
            }
        }

        /**
         * Shows the "Vocab Quiz vs MCQs" choice modal and wires up the buttons
         * to kick off the appropriate quiz.
         */
        function openVocabQuizChoiceModal(monthId, weekId, dayIndex, rowIndex) {
            const modal = document.getElementById('vocab-quiz-choice-modal');
            const vocabBtn = document.getElementById('vocab-quiz-choice-vocab-btn');
            const mcqBtn = document.getElementById('vocab-quiz-choice-mcq-btn');
            if (!modal || !vocabBtn || !mcqBtn) return;

            // Force to front / top of stacking order, consistent with other
            // confirmation-style modals in this app.
            document.body.appendChild(modal);
            modal.style.zIndex = '130';
            modal.style.display = 'block';

            vocabBtn.onclick = () => {
                modal.style.display = 'none';
                startQuiz(monthId, weekId, dayIndex, rowIndex);
            };
            mcqBtn.onclick = () => {
                modal.style.display = 'none';
                startMcqQuiz(monthId, weekId, dayIndex, rowIndex);
            };
        }
        // --- END: Req 2 ---

		// 5. "Quiz" বাটনে ক্লিক করলে (Vocabulary-এর জন্য)
        async function startQuiz(monthId, weekId, dayIndex, rowIndex) {
			isWeaknessTest = false;
            quizTitle.textContent = 'Vocabulary Quiz';
            window.currentQuizSourceInfo = { monthId, weekId, dayIndex, rowIndex };
            currentMcqTarget = null; 
            
            // --- START: FIX FOR OVERLAPPING SCREENS ---
            quizModal.style.display = "block";
            
            // Force hide Main, Results, and Review screens using inline styles
            quizMainScreen.classList.add('hidden');
            quizMainScreen.style.display = 'none'; 
            
            quizResultsScreen.classList.add('hidden');
            quizResultsScreen.style.display = 'none'; // This line fixes the issue
            
            quizReviewScreen.classList.add('hidden');
            quizReviewScreen.style.display = 'none';

            // Show Start Screen
            quizStartScreen.classList.remove('hidden');
            quizStartScreen.style.display = ''; 
            // --- END: FIX FOR OVERLAPPING SCREENS ---
            
            quizStartMessage.textContent = "Loading vocabulary...";
            quizStartBtn.classList.add('hidden');
            document.getElementById('quiz-total-time-warning').style.display = 'none';

            try {
                // --- START: MODIFIED ---
                const weekDocRef = doc(db, getUserPlansCollectionPath(), monthId, 'weeks', weekId);
                const weekDocSnap = await getDoc(weekDocRef);
                if (!weekDocSnap.exists()) throw new Error("Week document not found.");

                const rowData = weekDocSnap.data().days?.[dayIndex]?.rows?.[rowIndex];
                // --- END: MODIFIED ---
                
                if (!rowData) throw new Error("Row data not found.");

                window.currentQuizSubjectInfo = { subjectName: rowData.subject || "Vocabulary", topicDetail: "Row Vocabulary" };
                const vocabData = rowData.vocabData;

                if (!vocabData || vocabData.length < 4) { 
                    quizStartMessage.textContent = "You need at least 4 vocabulary words in this row to start a quiz.";
                    return;
                }
            
                const questionList = preProcessVocab(vocabData);
                currentVocabData = questionList; 
                currentMcqData = null; 

                quizStartMessage.textContent = "Loading global vocabulary pool...";
                let optionPool = await getGlobalVocabPool(monthId, weekId, dayIndex);

                if (optionPool.allWords.length < 4) {
                    console.warn("No previous vocab found. Using current day's vocab as option pool.");
                    optionPool = {
                        allWords: questionList.map(v => v.word),
                        allBanglaMeanings: questionList.map(v => v.banglaMeaning),
                        allSynonyms: questionList.map(v => v.synonym).filter(Boolean),
                        allAntonyms: questionList.map(v => v.antonym).filter(Boolean)
                    };
                } else {
                    if (!optionPool.allAntonyms) optionPool.allAntonyms = [];
                    questionList.forEach(v => {
                        if(v.word) optionPool.allWords.push(v.word);
                        if(v.banglaMeaning) optionPool.allBanglaMeanings.push(v.banglaMeaning);
                        if (v.synonym) optionPool.allSynonyms.push(v.synonym);
                        if (v.antonym) optionPool.allAntonyms.push(v.antonym);
                    });
                }

                currentOptionPool = optionPool;
                currentQuizQuestions = []; 
                
                const totalQuestions = questionList.length + questionList.filter(v => v.synonym).length + questionList.filter(v => v.antonym).length;
                const totalTimeInSeconds = totalQuestions * quizSettings.timePerQuestion;
                
                const warningP = document.getElementById('quiz-total-time-warning');
                document.getElementById('display-total-time').textContent = formatTime(totalTimeInSeconds);
                warningP.style.display = 'block';
                
                quizStartMessage.textContent = `Ready to test yourself on ${vocabData.length} words from this day's vocab?`;
				window._pendingQuizQuestionCount = totalQuestions;
				updateQuizStartScreenUI(); // <--- Add this
                quizStartBtn.classList.remove('hidden');
                
                const newStartBtn = quizStartBtn.cloneNode(true);
                quizStartBtn.parentNode.replaceChild(newStartBtn, quizStartBtn);
                newStartBtn.addEventListener('click', runQuizGame);
                quizStartBtn = newStartBtn; 
                
            } catch (error) {
                console.error("Error loading vocab quiz data:", error);
                quizStartMessage.textContent = "Could not load quiz data. Please try again.";
                window.currentQuizSubjectInfo = { subjectName: 'Vocabulary', topicDetail: 'Error loading topic' }; 
            }
        }
		
		
        // 5. "MCQ Test" বাটনে ক্লিক করলে (UPGRADED)
        async function startMcqQuiz(monthId, weekId, dayIndex, rowIndex) {
			isWeaknessTest = false;
            quizTitle.textContent = 'MCQ Quiz';
			currentMcqTarget = { monthId, weekId, dayIndex, rowIndex };
			
            // --- START: FIX FOR OVERLAPPING SCREENS ---
            quizModal.style.display = "block";
            
            // Force hide Main, Results, and Review screens using inline styles
            quizMainScreen.classList.add('hidden');
            quizMainScreen.style.display = 'none'; 
            
            quizResultsScreen.classList.add('hidden');
            quizResultsScreen.style.display = 'none';
            
            quizReviewScreen.classList.add('hidden');
            quizReviewScreen.style.display = 'none';

            // Show Start Screen
            quizStartScreen.classList.remove('hidden');
            quizStartScreen.style.display = ''; 
            // --- END: FIX FOR OVERLAPPING SCREENS ---

            quizStartMessage.textContent = "Loading quiz data...";
            quizStartBtn.classList.add('hidden');
            document.getElementById('quiz-total-time-warning').style.display = 'none';
            
            try {
                // --- START: MODIFIED ---
                const weekDocRef = doc(db, getUserPlansCollectionPath(), monthId, 'weeks', weekId);
                const weekDocSnap = await getDoc(weekDocRef);
                if (!weekDocSnap.exists()) throw new Error("Week document not found.");

                const dayData = weekDocSnap.data().days?.[dayIndex];
                // --- END: MODIFIED ---
                
                if (!dayData) throw new Error("Day data not found.");
                
                const rowData = dayData?.rows?.[rowIndex]; 
                const subjectName = rowData?.subject || 'MCQ';
                const topicDetail = rowData?.topic || 'N/A';
                window.currentQuizSubjectInfo = { subjectName, topicDetail };
                
                let mcqData = [];

                if (rowIndex !== null) {
                    mcqData = dayData.rows?.[rowIndex]?.mcqData || [];
                } else {
                    mcqData = dayData.rows?.reduce((acc, row) => {
                        if (row.mcqData) {
                            acc.push(...row.mcqData);
                        }
                        return acc;
                    }, []) || [];
                }

                if (!mcqData || mcqData.length < 1) { 
                    quizStartMessage.textContent = "No MCQs found to start a quiz.";
                    return;
                }

                currentMcqData = mcqData;
                currentVocabData = null;
                const rawList = currentMcqData.map(mcq => cloneQuizQuestionWithProcessedOptions(mcq));
                currentSerialQuestions = rawList;
				currentQuizQuestions = (quizSettings.shuffleQuestions !== false)
                    ? shuffleArray(rawList.map(q => ({ ...q })))
                    : rawList.map(q => ({ ...q }));
                
                const totalQuestions = currentQuizQuestions.length;
                const totalTimeInSeconds = totalQuestions * quizSettings.timePerQuestion;
                
                const warningP = document.getElementById('quiz-total-time-warning');
                document.getElementById('display-total-time').textContent = formatTime(totalTimeInSeconds);
                warningP.style.display = 'block';
                
                quizStartMessage.textContent = `Ready to test yourself on ${totalQuestions} MCQs from this row?`;
				window._pendingQuizQuestionCount = totalQuestions;
				updateQuizStartScreenUI(); // <--- Add this
                quizStartBtn.classList.remove('hidden');
                
                const newStartBtn = quizStartBtn.cloneNode(true);
                quizStartBtn.parentNode.replaceChild(newStartBtn, quizStartBtn);
                newStartBtn.addEventListener('click', runQuizGame);
                quizStartBtn = newStartBtn; 
                
            } catch (error) {
                console.error("Error loading MCQ quiz data:", error);
                quizStartMessage.textContent = "Could not load quiz data. Please try again.";
                window.currentQuizSubjectInfo = { subjectName: 'MCQ', topicDetail: 'Error loading topic' };
            }
        }

        // --- END: NEW MCQ FEATURE LOGIC ---
		
		// --- START: NEW MASTER MCQ LIST & QUIZ CENTER LOGIC ---

        // 1. DOM Elements
        
        const masterMcqContent = document.getElementById('master-mcq-content');
        const totalMcqCountSpan = document.getElementById('total-mcq-count');
        const mcqQuizCenterModal = document.getElementById('mcq-quiz-center-modal');
        const mcqQuizCenterContent = document.getElementById('mcq-quiz-center-content');

        

			

        // 4. Add listener for the "Test Yourself" button in the Master MCQ List
        document.getElementById('show-mcq-quiz-center-btn').addEventListener('click', openMcqQuizCenter);

        // 5. Function to build the MCQ Quiz Center (LOGIC FIXED)
        async function openMcqQuizCenter() {
            mcqQuizCenterModal.style.display = "block";
            mcqQuizCenterContent.innerHTML = '<p class="text-center text-gray-500 italic py-5">Loading available quizzes...</p>';

            let quizCenterHtml = '';
            let quizzesFound = 0;

            try {
                const plansCollectionPath = getUserPlansCollectionPath();
                const q = query(collection(db, plansCollectionPath), orderBy(documentId(), "asc"));
                const querySnapshot = await getDocs(q);

                for (const docSnap of querySnapshot.docs) {
                    const monthId = docSnap.id;
                    const monthData = docSnap.data();
                    const monthName = monthData.monthName || monthId;

                    let monthMcqs = [];
                    let monthHtml = `<h3>${monthName}</h3>`;
                    let monthHasMcqs = false;
                    
                    // --- START: MODIFIED ---
                    const weeksCollectionRef = collection(db, docSnap.ref.path, 'weeks');
                    const weeksQuerySnapshot = await getDocs(weeksCollectionRef);
                    // --- END: MODIFIED ---

                    for (const weekId of ['week1', 'week2', 'week3', 'week4']) {
                        // --- START: MODIFIED ---
                        const weekDoc = weeksQuerySnapshot.docs.find(d => d.id === weekId);
                        if (!weekDoc) continue;
                        const weekData = weekDoc.data();
                        // --- END: MODIFIED ---
                        
                        if (!weekData || !weekData.days) continue;

                        let weekMcqs = [];
                        let weekHtml = `<h4>${weekId.replace('week', 'Week ')}</h4>`;
                        let weekHasMcqs = false;

                        for (let dayIndex = 0; dayIndex < weekData.days.length; dayIndex++) {
                            const day = weekData.days[dayIndex];
                            
                            const dayMcqs = day.rows?.reduce((acc, row) => {
                                if (row.mcqData) acc.push(...row.mcqData);
                                return acc;
                            }, []) || [];

                            if (dayMcqs.length > 0) {
                                quizzesFound++;
                                monthHasMcqs = true;
                                weekHasMcqs = true;
                                weekMcqs.push(...dayMcqs);
                                
                                weekHtml += `<button class="mcq-center-btn day-btn" data-quiz-type="day" data-month-id="${monthId}" data-week-id="${weekId}" data-day-index="${dayIndex}">
                                    Day ${day.dayNumber} (${dayMcqs.length} MCQs)
                                </button>`;
                            }
                        }

                        if (weekHasMcqs) {
                            monthMcqs.push(...weekMcqs);
                            weekHtml = `
                                <h4>${weekId.replace('week', 'Week ')}</h4>
                                <button class="mcq-center-btn week-btn" data-quiz-type="week" data-month-id="${monthId}" data-week-id="${weekId}">
                                    Test All Week ${weekId.replace('week', '')} MCQs (${weekMcqs.length})
                                </button>
                                ${weekHtml.substring(weekHtml.indexOf('</h4>') + 5)}
                            `;
                            monthHtml += weekHtml;
                        }
                    }

                    if (monthHasMcqs) {
                        monthHtml = `
                            <h3>${monthName}</h3>
                            <button class="mcq-center-btn month-btn" data-quiz-type="month" data-month-id="${monthId}">
                                Test All ${monthName} MCQs (${monthMcqs.length})
                            </button>
                            ${monthHtml.substring(monthHtml.indexOf('</h3>') + 5)}
                        `;
                        quizCenterHtml += monthHtml;
                    }
                }

                if (quizzesFound === 0) {
                    mcqQuizCenterContent.innerHTML = '<p class="text-center text-gray-500 italic py-5">No MCQ quizzes available. Add MCQs to any day to start.</p>';
                } else {
                    mcqQuizCenterContent.innerHTML = quizCenterHtml;
                }

            } catch (error) {
                console.error("Error loading MCQ quizzes:", error);
                mcqQuizCenterContent.innerHTML = '<p class="text-center text-red-500 py-5">Could not load quizzes.</p>';
            }
        }

        // 6. Add listener for the new MCQ Quiz Center buttons
        mcqQuizCenterContent.addEventListener('click', (e) => {
            const button = e.target.closest('.mcq-center-btn');
            if (button) {
                const { quizType, monthId, weekId, dayIndex } = button.dataset;
                startAggregatedMcqQuiz(quizType, monthId, weekId, dayIndex);
            }
        });

        // 7. Function to start a quiz (day, week, or month) (LOGIC FIXED)
        async function startAggregatedMcqQuiz(quizType, monthId, weekId = null, dayIndex = null) {
			isWeaknessTest = false;
            quizTitle.textContent = 'MCQ Quiz';
			currentMcqTarget = { quizType, monthId, weekId, dayIndex };
            closeModal('mcq-quiz-center-modal');
			
            // --- START: FIX FOR OVERLAPPING SCREENS ---
            quizModal.style.display = "block";
            
            // Force hide Main, Results, and Review screens
            quizMainScreen.classList.add('hidden');
            quizMainScreen.style.display = 'none';
            
            quizResultsScreen.classList.add('hidden');
            quizResultsScreen.style.display = 'none'; // Critical fix
            
            quizReviewScreen.classList.add('hidden');
            quizReviewScreen.style.display = 'none';

            // Show Start Screen
            quizStartScreen.classList.remove('hidden');
            quizStartScreen.style.display = '';
            // --- END: FIX FOR OVERLAPPING SCREENS ---
            
            quizStartMessage.textContent = `Loading ${quizType} quiz...`;
            quizStartBtn.classList.add('hidden');
            document.getElementById('quiz-total-time-warning').style.display = 'none';

            try {
                // --- START: MODIFIED ---
                const monthDocRef = doc(db, getUserPlansCollectionPath(), monthId);
                const weeksCollectionRef = collection(db, monthDocRef.path, 'weeks');
                // --- END: MODIFIED ---
                
                let aggregatedMcqs = [];
                let quizTitle = '';

                if (quizType === 'day') {
                    const weekDocRef = doc(weeksCollectionRef, weekId);
                    const weekDocSnap = await getDoc(weekDocRef);
                    if (!weekDocSnap.exists()) throw new Error("Week document not found.");
                    
                    const day = weekDocSnap.data().days?.[dayIndex];
                    if (!day) throw new Error("Day data not found.");
                    
                    day.rows?.forEach(row => {
                        if (row.mcqData) aggregatedMcqs.push(...row.mcqData);
                    });
                    quizTitle = `Day ${day.dayNumber} - ${weekId.replace('week', 'Week ')}`;
                    
                } else if (quizType === 'week') {
                    const weekDocRef = doc(weeksCollectionRef, weekId);
                    const weekDocSnap = await getDoc(weekDocRef);
                    if (!weekDocSnap.exists()) throw new Error("Week document not found.");
                    
                    const weekData = weekDocSnap.data();
                    if (weekData && weekData.days) {
                        for (const day of weekData.days) {
                            day.rows?.forEach(row => {
                                if (row.mcqData) aggregatedMcqs.push(...row.mcqData);
                            });
                        }
                    }
                    quizTitle = `${weekId.replace('week', 'Week ')} - ${monthId}`;
                    
                } else if (quizType === 'month') {
                    const weeksQuerySnapshot = await getDocs(weeksCollectionRef);
                    for (const weekDocSnap of weeksQuerySnapshot.docs) {
                        const weekData = weekDocSnap.data();
                        if (weekData && weekData.days) {
                            for (const day of weekData.days) {
                                day.rows?.forEach(row => {
                                    if (row.mcqData) aggregatedMcqs.push(...row.mcqData);
                                });
                            }
                        }
                    }
                    quizTitle = `${monthId} - All MCQs`;
                }
				
                window.currentQuizSubjectInfo = { subjectName: "Aggregated", topicDetail: quizTitle };
                if (aggregatedMcqs.length === 0) {
                    quizStartMessage.textContent = "No MCQs found for this selection.";
                    return;
                }
                
                currentMcqData = aggregatedMcqs; 
                currentVocabData = null;
                const rawList = currentMcqData.map(mcq => cloneQuizQuestionWithProcessedOptions(mcq));
                currentSerialQuestions = rawList;
				currentQuizQuestions = (quizSettings.shuffleQuestions !== false)
                    ? shuffleArray(rawList.map(q => ({ ...q })))
                    : rawList.map(q => ({ ...q }));
                
                const totalQuestions = currentQuizQuestions.length;
                const totalTimeInSeconds = totalQuestions * quizSettings.timePerQuestion;
                
                const warningP = document.getElementById('quiz-total-time-warning');
                document.getElementById('display-total-time').textContent = formatTime(totalTimeInSeconds);
                warningP.style.display = 'block';
                
                quizStartMessage.textContent = `Ready to test yourself on ${totalQuestions} MCQs?`;
				window._pendingQuizQuestionCount = totalQuestions;
				updateQuizStartScreenUI(); // <--- Add this
                quizStartBtn.classList.remove('hidden');
                
                const newStartBtn = quizStartBtn.cloneNode(true);
                quizStartBtn.parentNode.replaceChild(newStartBtn, quizStartBtn);
                newStartBtn.addEventListener('click', runQuizGame);
                quizStartBtn = newStartBtn; 
                
            } catch (error) {
                console.error("Error loading aggregated MCQ quiz data:", error);
                quizStartMessage.textContent = "Could not load quiz data. Please try again.";
                window.currentQuizSubjectInfo = { subjectName: 'Aggregated', topicDetail: 'Error loading topic' }; 
            }
        }

        // --- END: NEW MASTER MCQ LIST & QUIZ CENTER LOGIC ---
		
		// --- START: NEW TIMER HELPER FUNCTIONS ---
        function pad(num) {
            return num.toString().padStart(2, '0');
        }

        function formatTime(totalSeconds) {
            const hours = Math.floor(totalSeconds / 3600);
            const minutes = Math.floor((totalSeconds % 3600) / 60);
            const seconds = totalSeconds % 60;
            
            if (hours > 0) {
                return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
            }
            return `${pad(minutes)}:${pad(seconds)}`;
        }
        // --- END: NEW TIMER HELPER FUNCTIONS ---
		
		// --- START: NEW 2-FACTOR DELETE FUNCTIONS ---

        /**
         * ধাপ ২: দ্বিতীয় কনফার্মেশন মোডালটি দেখায়
         */
        function showDeleteMonthSecondStep(monthId, monthName) {
            currentMonthDeleteTarget = { monthId, monthName }; // টার্গেট সেভ করুন
            const challengePhrase = `I want to delete ${monthId}'s entirely`;

            // মোডালটি প্রস্তুত করুন
            deleteMonthTitle.textContent = `Final Confirmation: Delete ${monthName}?`;
            deleteMonthChallengeText.textContent = challengePhrase;
            deleteMonthInput.value = ''; // ইনপুট ক্লিয়ার করুন
            deleteMonthError.classList.add('hidden'); // এরর হাইড করুন
            deleteMonthInput.classList.remove('input-error');
            deleteMonthConfirmBtn.disabled = true; // বাটনটি ডিজেবল করুন

            deleteMonthConfirmModal.style.display = 'block';
            deleteMonthInput.focus();
        }

        /**
         * ইনপুট টাইপ করার সময় বাটন এনাবল/ডিজেবল করে
         */
        deleteMonthInput.addEventListener('input', () => {
            if (!currentMonthDeleteTarget) return;
            const challengePhrase = `I want to delete ${currentMonthDeleteTarget.monthId}'s entirely`;
            
            if (deleteMonthInput.value === challengePhrase) {
                deleteMonthConfirmBtn.disabled = false;
                deleteMonthError.classList.add('hidden');
                deleteMonthInput.classList.remove('input-error');
            } else {
                deleteMonthConfirmBtn.disabled = true;
            }
        });

        /**
         * ধাপ ৩: "ফাইনাল ডিলিট" বাটনে ক্লিক করলে কল হয়
         */
        deleteMonthConfirmBtn.addEventListener('click', () => {
            if (!currentMonthDeleteTarget) return;
            
            const { monthId } = currentMonthDeleteTarget;
            const challengePhrase = `I want to delete ${monthId}'s entirely`;

            if (deleteMonthInput.value === challengePhrase) {
                // ম্যাচ করেছে!
                closeModal('delete-month-confirm-modal');
                deleteMonth(monthId); // আসল ডিলিট ফাংশনটি কল করুন
                currentMonthDeleteTarget = null;
            } else {
                // ম্যাচ করেনি
                deleteMonthError.classList.remove('hidden');
                deleteMonthInput.classList.add('input-error');
                deleteMonthInput.value = '';
            }
        });

        /**
         * ক্যানসেল বাটনে ক্লিক করলে
         */
        deleteMonthCancelBtn.addEventListener('click', () => {
            closeModal('delete-month-confirm-modal');
            currentMonthDeleteTarget = null;
        });

        // --- END: NEW 2-FACTOR DELETE FUNCTIONS ---
		
		// --- START: NEW SAVE QUIZ RESULT LOGIC ---
document.getElementById('quiz-save-btn').addEventListener('click', async () => {
    if (!currentQuizResultData) {
        showCustomAlert("No result data to save.", "error");
        return;
    }
    if (!currentUser || !userId) {
        showCustomAlert("You must be logged in to save results.", "error");
        return;
    }

    // const saveBtn = document.getElementById('quiz-save-btn'); // <-- REMOVED CONST
    saveBtn.disabled = true;
    saveBtn.innerHTML = `<i class="fas fa-spinner fa-spin mr-2"></i>Saving...`;

    try {
        const resultsCollectionPath = getUserResultsCollectionPath();
        const resultsCollection = collection(db, resultsCollectionPath);
        
        // Add the timestamp *now*
        currentQuizResultData.saveTimestamp = Timestamp.now();
        
        await addDoc(resultsCollection, currentQuizResultData);

        // Invalidate cache
        savedResultsCache = null;
		await saveWrongQuestionsToReview(currentQuizResultData);
        showCustomAlert("Result saved successfully!", "success");
        saveBtn.innerHTML = `<i class="fas fa-check mr-2"></i>Saved!`;
        // We leave it disabled to prevent duplicate saves
		isQuizResultSaved = true; // <--- ADD THIS (Mark as saved)

    } catch (error) {
        console.error("Error saving quiz result:", error);
        showCustomAlert("Could not save result. Please try again.", "error");
        saveBtn.disabled = false; // Re-enable on error
        saveBtn.innerHTML = `<i class="fas fa-save mr-2"></i>Save`;
    }
});
// --- END: NEW SAVE QUIZ RESULT LOGIC ---


// --- START: NEW RESULT SHEET LOGIC ---

// --- DOM Elements for Result Sheet ---
const resultSheetModal = document.getElementById('result-sheet-modal');
const showResultsSheetBtn = document.getElementById('show-results-sheet-btn');

// --- MODIFIED ---
const tabBtnByDay = document.getElementById('tab-btn-by-day');
const tabBtnBySubject = document.getElementById('tab-btn-by-subject');
const tabBtnReviewYourself = document.getElementById('tab-btn-review-yourself');
const tabContentReviewYourself = document.getElementById('tab-content-review-yourself');
const reviewWrongAnsContent = document.getElementById('review-wrong-ans-content');
const tabContentByDay = document.getElementById('tab-content-by-day');
const tabContentBySubject = document.getElementById('tab-content-by-subject');
const byDayResultsList = document.getElementById('by-day-results-list');
const subjectSubTabsNav = document.getElementById('subject-sub-tabs-nav');
const subjectSubTabsContent = document.getElementById('subject-sub-tabs-content');
// --- END MODIFIED ---

const savedQuizReviewBtn = document.getElementById('saved-quiz-review-btn');
let tempSavedReviewData = null; // Holds questions for the review button
let currentViewingSavedResult = null; // Holds the ENTIRE result for printing and retrying

// --- Open the Result Sheet ---
showResultsSheetBtn.addEventListener('click', () => {
    resultSheetModal.style.display = 'block';
    loadAndDisplayResults();
});

// --- Tab Switching (Updated for 3 Tabs) ---
tabBtnByDay.addEventListener('click', () => {
    // Activate Day
    tabBtnByDay.classList.add('active-tab');
    tabBtnBySubject.classList.remove('active-tab');
    if(tabBtnReviewYourself) tabBtnReviewYourself.classList.remove('active-tab');

    // Show Content
    tabContentByDay.classList.remove('hidden');
    tabContentBySubject.classList.add('hidden');
    if(tabContentReviewYourself) tabContentReviewYourself.classList.add('hidden');
});

tabBtnBySubject.addEventListener('click', () => {
    // Activate Subject
    tabBtnBySubject.classList.add('active-tab');
    tabBtnByDay.classList.remove('active-tab');
    if(tabBtnReviewYourself) tabBtnReviewYourself.classList.remove('active-tab');

    // Show Content
    tabContentBySubject.classList.remove('hidden');
    tabContentByDay.classList.add('hidden');
    if(tabContentReviewYourself) tabContentReviewYourself.classList.add('hidden');
});

if (tabBtnReviewYourself) {
    tabBtnReviewYourself.addEventListener('click', () => {
        // Activate Review
        tabBtnReviewYourself.classList.add('active-tab');
        tabBtnByDay.classList.remove('active-tab');
        tabBtnBySubject.classList.remove('active-tab');
        
        // Show Content
        tabContentReviewYourself.classList.remove('hidden');
        tabContentByDay.classList.add('hidden');
        tabContentBySubject.classList.add('hidden');

        // Load Data
        loadReviewWrongAnswers();
    });
}


// --- Fetch and Render Data ---
async function loadAndDisplayResults() {
    if (!currentUser || !userId) {
        byDayResultsList.innerHTML = `<p class="text-center text-red-500 py-10">Please log in to see results.</p>`;
        subjectSubTabsContent.innerHTML = `<p class="text-center text-red-500 py-10">Please log in to see results.</p>`;
        return;
    }

    // Use cache if available
    if (savedResultsCache) {
        console.log("Loading results from cache...");
        renderResults(savedResultsCache);
        return;
    }

    // Set loading state
    byDayResultsList.innerHTML = getListSkeleton();
    subjectSubTabsNav.innerHTML = '';
    subjectSubTabsContent.innerHTML = getListSkeleton();

    try {
        console.log("Fetching results from Firestore...");
        const resultsCollectionPath = getUserResultsCollectionPath();
        const q = query(collection(db, resultsCollectionPath), orderBy("saveTimestamp", "desc"));
        
        const querySnapshot = await getDocs(q);
        
        const allResults = [];
        querySnapshot.forEach((doc) => {
            allResults.push({ id: doc.id, ...doc.data() });
        });

        savedResultsCache = allResults; // Store in cache
        renderResults(allResults);

    } catch (error) {
        console.error("Error fetching results:", error);
        byDayResultsList.innerHTML = `<p class="text-center text-red-500 py-10">Error loading results.</p>`;
        subjectSubTabsContent.innerHTML = `<p class="text-center text-red-500 py-10">Error loading results.</p>`;
    }
}

// --- Render Helper (UPGRADED for "By Day" and "By Subject") ---
function renderResults(allResults) {
    
    // --- 1. Render "By Day" Tab ---
    const byDayStats = calculateOverallStats(allResults); // Stats for ALL results
    // We pass 'by-day' to createResultsTable to use the correct topicName
    byDayResultsList.innerHTML = createResultsTable(allResults, 'by-day', byDayStats);

    // --- 2. Render "By Subject" Tab ---
    
    // Group results by subjectName
    const subjectGroups = {};
    allResults.forEach(res => {
        // Normalize subject name, or default to "Aggregated"
        const subject = res.subjectName || 'Aggregated';
        if (!subjectGroups[subject]) {
            subjectGroups[subject] = [];
        }
        subjectGroups[subject].push(res);
    });

    // Get sorted list of subject names
    // We want "Aggregated" to be last.
    const subjectNames = Object.keys(subjectGroups).sort((a, b) => {
        if (a === 'Aggregated') return 1;
        if (b === 'Aggregated') return -1;
        return a.localeCompare(b);
    });
    
    if (subjectNames.length === 0) {
        subjectSubTabsNav.innerHTML = '';
        subjectSubTabsContent.innerHTML = `<p class="text-center text-gray-500 italic py-10">No subject-specific results found.</p>`;
    } else {
        // Create sub-tab navigation
        subjectSubTabsNav.innerHTML = subjectNames.map((subject, index) => `
            <button class="result-tab-btn ${index === 0 ? 'active-tab' : ''}" data-subject-tab="${escapeHtml(subject)}">
                ${escapeHtml(subject)}
            </button>
        `).join('');

        // Create sub-tab content
        subjectSubTabsContent.innerHTML = subjectNames.map((subject, index) => {
            const resultsForSubject = subjectGroups[subject];
            const subjectStats = calculateOverallStats(resultsForSubject);
            const subjectId = subject.replace(/[^a-zA-Z0-9]/g, '-'); // Create a safe ID
            // We pass 'by-subject' to createResultsTable to use the topicDetail
            return `
                <div id="sub-tab-content-${subjectId}" class="result-tab-content ${index === 0 ? '' : 'hidden'}">
                    ${createResultsTable(resultsForSubject, 'by-subject', subjectStats)}
                </div>
            `;
        }).join('');

        // Add event listeners for sub-tabs
        subjectSubTabsNav.querySelectorAll('.result-tab-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                // Deactivate all nav buttons and hide all content
                subjectSubTabsNav.querySelectorAll('.result-tab-btn').forEach(b => b.classList.remove('active-tab'));
                subjectSubTabsContent.querySelectorAll('.result-tab-content').forEach(c => c.classList.add('hidden'));
                
                // Activate the clicked one
                btn.classList.add('active-tab');
                const subject = btn.dataset.subjectTab;
                const contentId = `sub-tab-content-${subject.replace(/[^a-zA-Z0-9]/g, '-')}`;
                document.getElementById(contentId)?.classList.remove('hidden');
            });
        });
    }

    // --- 3. Attach Listeners for "View" buttons and links ---
    // (These must be re-attached every time we render)
    attachViewResultListeners(allResults);
    attachTopicLinkListeners(); 
    attachChartButtonListeners(); 
}
	
// --- ৫. মোট হিসাব করার জন্য নতুন ফাংশন ---
function calculateOverallStats(results) {
    let totalObtained = 0;
    let totalFull = 0;
    let totalTime = 0;

    results.forEach(res => {
        totalObtained += res.finalScore;
        totalFull += res.totalQuestions;
        totalTime += res.timeTakenInSeconds;
    });

    const overallPercentage = (totalFull > 0) ? (Math.max(0, totalObtained) / totalFull) * 100 : 0;

    return {
        totalObtained: totalObtained,
        totalFull: totalFull,
        totalTime: totalTime,
        overallPercentage: overallPercentage.toFixed(1)
    };
}

function createResultsTable(results, tableType, stats) { 
    if (results.length === 0) {
        return `<p class="text-center text-gray-500 italic py-10">No results found for this view.</p>`;
    }

    const rows = results.map((res, index) => {
        const date = res.saveTimestamp?.toDate ? res.saveTimestamp.toDate().toLocaleDateString('en-US', {
            year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'
        }) : 'N/A';
        
        let topicDisplayName = '';
        if (tableType === 'by-day') {
            topicDisplayName = res.topicName;
        } else { 
            topicDisplayName = res.topicDetail;
        }
        
        const topicLinkHtml = `
            <a href="${res.topicLink || '#'}" class="topic-link" 
               data-link="${res.topicLink || '#'}" 
               data-link-type="${res.topicLink?.startsWith('#day') ? 'day' : (res.topicLink ? 'modal' : 'none')}">
                ${escapeHtml(topicDisplayName)}
            </a>
        `;
        
        // --- NEW COLUMN LOGIC ---
        const weakPointBadge = res.isWeakness 
            ? `<span class="px-2 py-1 bg-amber-100 text-amber-700 text-xs font-bold rounded-full">Yes</span>` 
            : `<span class="text-gray-300">-</span>`;
        // ------------------------
        
        return `
            <tr>
                <td class="sl-col">${index + 1}</td>
                <td class="date-col">${date}</td>
                <td class="topic-col">${topicLinkHtml}</td>
                
                <td class="text-center">${weakPointBadge}</td> 
                
                <td class="score-col">${res.finalScore.toFixed(2)}</td>
                <td class="score-col">${res.totalQuestions}</td>
                <td class="time-col">${formatTime(res.timeTakenInSeconds)}</td> 
                <td class="percent-col ${res.percentage >= 50 ? 'text-emerald-600' : 'text-red-600'}">${res.percentage}%</td>
                <td class="view-col">
                    <button class="action-button action-button-secondary text-xs view-saved-result-btn" data-result-id="${res.id}">
                        <i class="fas fa-eye mr-1"></i> View
                    </button>
                </td>
            </tr>
        `;
    }).join('');

    const chartButtonType = (tableType === 'by-day') ? 'all' : 'subject';

    return `
        <table>
            <thead>
                <tr>
                    <th class="sl-col">SL.</th>
                    <th class="date-col">Date</th>
                    <th class="topic-col">Exam Topic</th>
                    
                    <th class="text-center" style="width: 100px;">Weak Points</th>
                    
                    <th class="score-col">Obtained</th>
                    <th class="score-col">Full</th> 
                    <th class="time-col">Time Taken</th> 
                    <th class="percent-col">Percentage</th>
                    <th class="view-col">Summary</th>
                </tr>
            </thead>
            <tbody>
                ${rows}
            </tbody>
            <tfoot>
                <tr>
                    <th colspan="4">Overall Performance</th> <th class="score-col">${stats.totalObtained.toFixed(2)}</th>
                    <th class="score-col">${stats.totalFull}</th>
                    <th class="time-col">${formatTime(stats.totalTime)}</th>
                    <th class="percent-col">${stats.overallPercentage}%</th>
                    <th class="view-col">
                        <button class="action-button progress-chart-btn" data-chart-type="${chartButtonType}">
                            <i class="fas fa-chart-line mr-1"></i> Your Progress
                        </button>
                        </th>
                </tr>
            </tfoot>
        </table>
    `;
}

// --- Attach Listeners for "View" Buttons ---
function attachViewResultListeners(allResults) {
    const allButtons = document.querySelectorAll('.view-saved-result-btn');
    allButtons.forEach(btn => {
        // Prevent multiple listeners
        const newBtn = btn.cloneNode(true);
        btn.parentNode.replaceChild(newBtn, btn);

        newBtn.addEventListener('click', () => {
            const resultId = newBtn.dataset.resultId;
            // Find the full result object from our cached array
            const resultData = allResults.find(r => r.id === resultId);
            if (resultData) {
                openSavedResultModal(resultData);
            } else {
                showCustomAlert("Could not find result data.", "error");
            }
        });
    });
}

// --- ৩. টপিক লিঙ্কের জন্য নতুন লিসেনার ---
function attachTopicLinkListeners() {
    document.querySelectorAll('.topic-link').forEach(link => {
        // একাধিক লিসেনার যোগ করা এড়াতে লিঙ্কটি প্রতিস্থাপন করুন
        const newLink = link.cloneNode(true);
        link.parentNode.replaceChild(newLink, link);

        newLink.addEventListener('click', (e) => {
            e.preventDefault();
            const linkUrl = newLink.dataset.link;
            const linkType = newLink.dataset.linkType;

            if (linkType === 'day') {
                closeModal('result-sheet-modal'); // রেজাল্ট মোডাল বন্ধ করুন
                
                // লিঙ্কটি একটি অ্যাঙ্কর লিঙ্ক (e.g., #day-2025-10-week1-0)
                // আমাদের প্রথমে মাসটি লোড করতে হবে
                const parts = linkUrl.substring(1).split('-'); // #day-2025-10-week1-0
                const monthId = `${parts[1]}-${parts[2]}`; // 2025-10
                const anchor = linkUrl.substring(1); // The full ID, e.g., "day-2025-10-week1-0"
                
                // মাসটি প্রদর্শন করুন এবং অ্যাঙ্কর লিঙ্কটি পাস করুন
                displayMonthPlan(monthId, anchor);

            } else if (linkType === 'modal') {
                // এটি একটি কুইজ সেন্টার লিঙ্ক
                // closeModal('result-sheet-modal'); // <-- এই লাইনটি রিমুভ করা হয়েছে
                if (linkUrl === '#mcq-quiz-center') {
                    openMcqQuizCenter();
                } else if (linkUrl === '#vocab-quiz-center') {
                    openQuizCenter();
                }
            }
            // যদি linkType 'none' হয় তবে কিছুই করবেন না
        });
    });
}

// --- Open the "View Saved Result" Modal ---
function openSavedResultModal(resultData) {
    currentViewingSavedResult = resultData; // Set the global state
    document.getElementById('saved-result-topic-name').textContent = resultData.topicName;
    document.getElementById('saved-summary-answered-count').textContent = resultData.answeredCount;
    document.getElementById('saved-summary-correct-count').textContent = resultData.correctCount;
    document.getElementById('saved-summary-correct-score').textContent = `+${resultData.correctScore.toFixed(2)}`;
    document.getElementById('saved-summary-wrong-count').textContent = resultData.wrongCount;
    document.getElementById('saved-summary-wrong-score').textContent = resultData.wrongScore.toFixed(2);
    document.getElementById('saved-summary-not-answered-count').textContent = resultData.notAnsweredCount;
    document.getElementById('saved-summary-not-answered-score').textContent = `0.00`;
    document.getElementById('saved-summary-final-score').textContent = resultData.finalScore.toFixed(2);
    document.getElementById('saved-summary-percentage').textContent = `${resultData.percentage.toFixed(1)}%`;
    document.getElementById('saved-summary-time-taken').textContent = formatTime(resultData.timeTakenInSeconds);

    // Show/Hide review button (Modified for Skipped)
    if (resultData.wrongCount > 0 || resultData.notAnsweredCount > 0) {
        savedQuizReviewBtn.style.display = 'inline-flex';
        // Pass the question data to a temp variable for the review button to use
        tempSavedReviewData = resultData.questions;
    } else {
        savedQuizReviewBtn.style.display = 'none';
        tempSavedReviewData = null;
    }

    document.getElementById('view-saved-result-modal').style.display = 'block';
}

// --- Listener for the "Review Wrong" button in the SAVED modal ---
savedQuizReviewBtn.addEventListener('click', () => {
    // 1. Check if data exists. If NOT, stop and show error.
    if (!tempSavedReviewData) {
        showCustomAlert("No review data found.", "error");
        return;
    }
    
    // 2. Success! Set the flag so "Back" button knows where to go.
    // (This line must be OUTSIDE the if block)
    isReviewingSavedResult = true; 
    
    // 3. Set the data and show the screen
    currentQuizQuestions = tempSavedReviewData;
    showReviewScreen(); 
    
    // 4. Handle Modals
    closeModal('view-saved-result-modal');
    quizModal.style.display = 'block';
    
    quizStartScreen.classList.add('hidden');
    quizMainScreen.classList.add('hidden');
    quizResultsScreen.classList.add('hidden');
    quizReviewScreen.classList.remove('hidden');
});



// --- Listener for the "Try Again" button in the SAVED modal ---
document.getElementById('saved-quiz-restart-btn').addEventListener('click', () => {
    if (!currentViewingSavedResult || !currentViewingSavedResult.questions) {
        showCustomAlert("No quiz data found to restart.", "error");
        return;
    }
    
    // ১. গ্লোবাল কুইজ স্টেট সেট করুন
    currentVocabData = null; // সোর্স ক্লিয়ার করুন
    currentMcqData = null; // সোর্স ক্লিয়ার করুন

    // --- START: FIX ---
    const cleanQuestions = currentViewingSavedResult.questions.map(q => ({
        ...normalizeMcqItem(q),
        userAnswer: null, // পুরনো উত্তর রিসেট করুন
        userAnswerIndex: null,
        isCorrect: null   // পুরনো স্ট্যাটাস রিসেট করুন
    }));
    
    currentQuizQuestions = cleanQuestions; // পরিষ্কার প্রশ্নগুলো গ্লোবাল ভেরিয়েবলে সেট করুন
    // --- END: FIX ---
    
    // ২. "View Saved Result" মোডালটি বন্ধ করুন
    closeModal('view-saved-result-modal');
    
    // ৩. প্রধান কুইজ মোডালটি দেখান
    quizModal.style.display = 'block';
    
    // ৪. runQuizGame() ফাংশনটি কল করুন
    // এটি null সোর্স দেখে ফলব্যাক লজিক ব্যবহার করবে, অর্থাৎ সেভ করা প্রশ্নগুলোকেই আবার শাফল (shuffle) করবে
    runQuizGame();
});

// --- END: NEW RESULT SHEET LOGIC ---

		// --- START: NEW PROGRESS CHART LOGIC ---

/**
 * Attaches click listeners to the "Your Progress" buttons in the footer
 */
function attachChartButtonListeners() {
    document.querySelectorAll('.progress-chart-btn').forEach(btn => {
        // Prevent multiple listeners
        const newBtn = btn.cloneNode(true);
        btn.parentNode.replaceChild(newBtn, btn);

        newBtn.addEventListener('click', () => {
            if (!savedResultsCache) {
                showCustomAlert("Results data not found.", "error");
                return;
            }
            
            const type = newBtn.dataset.chartType; // 'all' or 'subject'
            let results = [];
            let title = '';

            if (type === 'all') {
                results = savedResultsCache;
                title = 'Overall Quiz Progress';
            } else { // 'subject'
                // --- START: FIX ---
                // Find the active subject tab *from the nav container*
                const subjectTab = subjectSubTabsNav.querySelector('.result-tab-btn.active-tab'); 
                // --- END: FIX ---
                const subjectName = subjectTab ? subjectTab.dataset.subjectTab : 'Unknown';
                results = savedResultsCache.filter(r => (r.subjectName || 'Aggregated') === subjectName);
                title = `${subjectName} Quiz Progress`;
            }
            
            openProgressChart(results, title); // <-- Pass title instead of type
        });
    });
}

/**
 * Prepares data and opens the chart modal
 */
function openProgressChart(results, title) {
    if (results.length === 0) {
        showCustomAlert("No data to display in chart.", "error");
        return;
    }

    const labels = [];
    const data = [];

    // Results are (desc), we must reverse them to (asc) for the chart
    results.slice().reverse().forEach(res => {
        // Format date as YYYY-MM-DD for consistency
        const date = res.saveTimestamp?.toDate ? res.saveTimestamp.toDate().toLocaleDateString('en-CA') : 'Unknown';
        labels.push(date);
        data.push(res.percentage);
    });
    
    document.getElementById('chart-modal-title').textContent = title;
    
    // Render the chart
    renderProgressChart(labels, data, title);
    
    // Show the modal
    document.getElementById('chart-modal').style.display = 'block';
}

/**
 * Renders the line chart using Chart.js
 */
function renderProgressChart(labels, data, title) {
    // Destroy the old chart instance if it exists
    if (progressChart) {
        progressChart.destroy();
    }
    
    const ctx = document.getElementById('progress-chart-canvas').getContext('2d');
    const chartTheme = getChartThemeColors();
    
    // Create a gradient fill
    const gradient = ctx.createLinearGradient(0, 0, 0, 400);
    gradient.addColorStop(0, 'rgba(16, 185, 129, 0.6)'); // emerald-500
    gradient.addColorStop(1, 'rgba(16, 185, 129, 0.05)');

    progressChart = new Chart(ctx, {
        type: 'line',
        data: {
            labels: labels,
            datasets: [{
                label: 'Percentage (%)',
                data: data,
                fill: true,
                backgroundColor: gradient, // Gradient fill
                borderColor: '#10b981', // emerald-500
                pointBackgroundColor: chartTheme.pointBg,
                pointBorderColor: '#10b981',
                pointHoverRadius: 7,
                pointHoverBackgroundColor: '#10b981',
                pointHoverBorderColor: chartTheme.pointBg,
                borderWidth: 3,
                tension: 0.1 // Smooth curves
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: {
                y: {
                    beginAtZero: true,
                    max: 100,
                    grid: {
                        color: chartTheme.grid
                    },
                    ticks: {
                        color: chartTheme.tick,
                        callback: function(value) {
                            return value + '%'; // Add % to Y-axis
                        }
                    }
                },
                x: {
                    grid: {
                        color: chartTheme.grid
                    },
                    ticks: {
                        color: chartTheme.tick,
                        maxRotation: 45,
                        minRotation: 45
                    }
                }
            },
            plugins: {
                legend: {
                    display: false // Hide the "Percentage (%)" label
                },
                tooltip: {
                    callbacks: {
                        label: function(context) {
                            return `Score: ${context.parsed.y}%`; // Tooltip text
                        }
                    }
                }
            }
        }
    });
}

// --- Helper for Summary Tables ---
function createSummaryCellHtml(topicsArray) {
    if (!topicsArray || topicsArray.length === 0) {
        return '<span class="text-gray-300">-</span>';
    }

    // Join content with dividers
    const fullContent = topicsArray.map(t => escapeHtml(t)).join('<br><hr class="my-1 border-gray-200">');
    
    // Always return the structure with a hidden button. 
    // We will verify overflow in the UI using updateSummaryButtons().
    return `
        <div class="summary-cell-wrapper">
            <div class="summary-cell-content">${fullContent}</div>
            <button class="summary-read-more-btn" style="display: none;" onclick="toggleSummaryRow(this)">...more</button>
        </div>
    `;
}

function updateSummaryButtons() {
    // Use requestAnimationFrame to ensure the DOM has updated layout
    requestAnimationFrame(() => {
        document.querySelectorAll('.summary-cell-wrapper').forEach(wrapper => {
            const content = wrapper.querySelector('.summary-cell-content');
            const btn = wrapper.querySelector('.summary-read-more-btn');
            
            if (content && btn) {
                // Check if content height exceeds visible height (plus 1px buffer)
                if (content.scrollHeight > content.clientHeight + 1) {
                    btn.style.display = 'inline-block';
                } else {
                    btn.style.display = 'none';
                }
            }
        });
    });
}

// Global function for the onclick event
window.toggleSummaryRow = function(btn) {
    // Find the parent TR
    const row = btn.closest('tr');
    if (row) {
        // Toggle the class on the ROW so all cells in this row expand together
        row.classList.toggle('expanded');
        
        // Update button text logic
        const isExpanded = row.classList.contains('expanded');
        // Find all buttons in this row to update their text
        row.querySelectorAll('.summary-read-more-btn').forEach(b => {
            b.textContent = isExpanded ? 'less' : '...more';
        });
    }
};

		
		// Helper to rebuild the Main Summary Table with Pagination & Color
        function getPaginatedMainTableHtml(sourceElementId) {
            const sourceDiv = document.getElementById(sourceElementId);
            const originalTable = sourceDiv ? sourceDiv.querySelector('table') : null;
            
            if (!originalTable) {
                return sourceDiv ? sourceDiv.innerHTML : ''; 
            }

            const MAX_ROWS_PER_PAGE = 11;
            const theadHtml = originalTable.querySelector('thead').innerHTML;
            const rows = Array.from(originalTable.querySelectorAll('tbody tr'));
            
            let html = '';
            let rowCount = 0;
            let isFirstTable = true;

            const startTable = () => {
                const breakHtml = isFirstTable ? '' : '<div style="page-break-before: always;"></div>';
                isFirstTable = false;
                rowCount = 1; 
                
                return `${breakHtml}
                    <table class="summary-print-table">
                        <thead>${theadHtml}</thead>
                        <tbody>`;
            };

            html += startTable();

            rows.forEach(row => {
                if (rowCount >= MAX_ROWS_PER_PAGE) {
                    html += `</tbody></table>${startTable()}`;
                }

                let newRowHtml = row.outerHTML;
                if (row.querySelector('td[colspan]')) {
                     html += newRowHtml.replace('class="', 'class="summary-section-header ');
                } else {
                    html += newRowHtml.replace('class="', 'class="summary-data-row ');
                }
                
                rowCount++;
            });

            html += '</tbody></table>';
            return html;
        }
		
        // --- START: PRINT FUNCTIONALITY (MOBILE ORIENTATION FIX) ---

        function printSummaryContent(contentId, title, headerHTML, extraContentHTML = '') {
            return new Promise((resolve, reject) => {
                // 1. Generate Paginated Main Table HTML
                const mainTableHTML = getPaginatedMainTableHtml(contentId);

                if (!mainTableHTML) {
                    showCustomAlert("No content to print.", "error");
                    resolve(); 
                    return;
                }

                // 2. CLEANUP: Remove ANY existing print iframe
                const existingIframe = document.querySelector('iframe[name="print-frame"]');
                if (existingIframe) {
                    document.body.removeChild(existingIframe);
                }

                // 3. Create a hidden Iframe
                const iframe = document.createElement('iframe');
                iframe.name = "print-frame";
                iframe.style.position = 'fixed';
                iframe.style.right = '0';
                iframe.style.bottom = '0';
                iframe.style.width = '0';
                iframe.style.height = '0';
                iframe.style.border = '0';
                document.body.appendChild(iframe);

                // 4. Define Styles (INCLUDES NEW SUMMARY CSS)
                const styles = `
                    <style>
                        ${getSelfHostedPrintFontsCss()}
                        
                        @page {
                            size: A4 landscape;
                            margin: 0.5cm; 
                            margin-bottom: 1cm; 
                        }
                        body {
                            font-family: 'Inter', 'Kalpurush', sans-serif;
                            padding: 20px;
                            color: #1f2937;
                            -webkit-print-color-adjust: exact;
                            print-color-adjust: exact;
                            background-color: white;
                            display: flex;
                            flex-direction: column;
                            min-height: 95vh; 
                        }
                        
                        /* HEADER & INFO */
                        .print-header-container { text-align: center; margin-bottom: 20px; border-bottom: 2px solid #10b981; padding-bottom: 15px; }
                        h1 { color: #059669; margin: 0 0 10px 0; font-size: 24px; }
                        .meta-info { display: flex; justify-content: center; gap: 30px; font-size: 14px; color: #374151; font-weight: 600; }
                        .user-info-row { display: flex; justify-content: center; gap: 20px; margin-top: 8px; font-size: 12px; color: #4b5563; font-weight: 500; }
                        .user-info-row span { font-weight: 600; color: #1f2937; }
                        
                        /* MAIN SUMMARY TABLE STYLES */
                        table.summary-print-table { width: 100%; border-collapse: collapse; font-size: 12px; margin-bottom: 20px; }
                        .summary-print-table thead th { background-color: #1f2937 !important; color: white !important; font-weight: bold; text-transform: uppercase; font-size: 11px; padding: 8px 10px; border: 1px solid #374151; text-align: center; }
                        .summary-print-table td { border: 1px solid #d1d5db; padding: 8px 10px; text-align: left; vertical-align: top; }
                        .summary-print-table tr td[colspan] { background-color: #047857 !important; color: white !important; font-weight: bold; text-align: center; }
                        .summary-print-table tbody tr:nth-child(even) { background-color: #f9fafb; }
                        .summary-print-table td:first-child { font-weight: 600; text-align: center; color: #1f2937; }
                        .summary-print-table td:last-child { font-weight: 700; text-align: center; color: #4b5563; }

                        /* Read More Button Cleanup */
                        .summary-read-more-btn { display: none !important; }
                        .summary-cell-content { max-height: none !important; -webkit-line-clamp: unset !important; display: block !important; overflow: visible !important; }
                        .summary-cell-wrapper { display: block; }

                        /* VOCAB STYLES */
                        .vocab-section-title { color: #059669; text-align: center; margin-top: 30px; margin-bottom: 10px; font-size: 18px; font-weight: bold; page-break-before: always; }
                        
                        .vocab-print-table { width: 100%; border-collapse: collapse; font-size: 16px; margin-bottom: 0; } 
                        .vocab-print-table th, .vocab-print-table td { border: 1px solid #d1d5db; padding: 6px 8px; text-align: left; vertical-align: middle; }
                        
                        .vocab-main-header th { background-color: #1f2937 !important; color: white !important; text-align: center; font-weight: bold; font-size: 14px; }
                        .vocab-week-header td { background-color: #047857 !important; color: white !important; font-weight: bold; text-align: center; font-size: 18px; padding: 8px; }
                        .vocab-day-header td { background-color: #10b981 !important; color: white !important; font-weight: bold; text-align: center; }
                        .vocab-data-row:nth-child(even) { background-color: #f9fafb; }
                        .vocab-col-divider { border-right: 2px solid #6b7280 !important; }

                        /* --- NEW SUMMARY STYLES --- */
                        .vocab-summary-container { 
                            margin-top: 25px; 
                            padding: 15px; 
                            background-color: #f9fafb; 
                            border: 1px solid #e5e7eb; 
                            border-radius: 8px; 
                            page-break-inside: avoid; 
                            width: fit-content;
                            min-width: 250px;
                        }
                        .summary-title { 
                            font-size: 16px; 
                            font-weight: 700; 
                            color: #059669; 
                            border-bottom: 2px solid #10b981; 
                            padding-bottom: 5px; 
                            margin-bottom: 10px; 
                        }
                        .summary-line { 
                            font-size: 14px; 
                            color: #374151; 
                            margin-bottom: 4px; 
                            font-weight: 600;
                        }
                        .month-total {
                            font-size: 15px;
                            color: #1f2937;
                            margin-bottom: 8px;
                        }
                        .week-breakdown {
                            padding-left: 10px;
                            border-left: 3px solid #d1fae5;
                        }

                        /* FOOTER */
                        .print-footer { 
                            margin-top: auto; 
                            padding-top: 30px; 
                            padding-bottom: 20px; 
                            text-align: center; 
                            font-size: 12px; 
                            color: #6b7280; 
                            border-top: 2px solid #10b981; 
                            background-color: white; 
                            page-break-inside: avoid; 
                        }
                        .print-footer a { color: #059669; text-decoration: none; font-weight: 600; }
                        
                        tr { page-break-inside: avoid; page-break-after: auto; }
                        thead { display: table-header-group; }
                        tfoot { display: table-footer-group; }
                    </style>
                `;

                // 5. Build HTML
                let htmlContent = `
                    <!DOCTYPE html>
                    <html>
                    <head><title>${title}</title>${styles}</head>
                    <body>
                        <div class="print-header-container">
                            <h1>${title}</h1>
                            ${headerHTML}
                        </div>
                        ${mainTableHTML}
                `;

                if (extraContentHTML) {
                    htmlContent += `
                        <div class="vocab-section">
                            <h2 class="vocab-section-title">Vocabulary List</h2>
                            ${extraContentHTML}
                        </div>
                    `;
                }

                htmlContent += `
                        <div class="print-footer">
                            Visit us at: <a href="https://classcaddy.netlify.app/">https://classcaddy.netlify.app/</a>
                        </div>
                    </body></html>
                `;

                // 6. Write content
                const frameDoc = iframe.contentWindow ? iframe.contentWindow.document : iframe.contentDocument;
                frameDoc.open();
                frameDoc.write(htmlContent);
                frameDoc.close();

                // 7. Execute Print
                setTimeout(() => {
                    try {
                        if (!iframe.contentWindow) {
                            throw new Error("Iframe window lost");
                        }
                        iframe.contentWindow.focus();
                        iframe.contentWindow.print();
                    } catch (e) {
                        console.error("Print execution failed:", e);
                    } finally {
                        resolve(); 
                    }
                }, 1000);
            });
        }
		
		
		
        function getMonthNameFromIndex(index) {
            const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
            return months[index] || "Unknown";
        }

// Helper to generate the Colorful Vocab Table with Summary (WORDS ONLY)
        // Helper to generate the Colorful Vocab Table with Summary (CORRECTED COUNT)
        async function fetchAndBuildVocabHtml(monthId, weekId = null) {
            let html = `
                <table class="vocab-print-table">
                    <thead>
                        <tr class="vocab-main-header">
                            <th style="width: 11%;">Word</th>
                            <th style="width: 14%;">Meaning</th>
                            <th style="width: 8%;" class="vocab-col-divider">Syn</th>
                            
                            <th style="width: 11%;">Word</th>
                            <th style="width: 14%;">Meaning</th>
                            <th style="width: 8%;" class="vocab-col-divider">Syn</th>
                            
                            <th style="width: 11%;">Word</th>
                            <th style="width: 14%;">Meaning</th>
                            <th style="width: 9%;">Syn</th>
                        </tr>
                    </thead>
                    <tbody>`;

            try {
                // --- 1. CALCULATE MONTH NAME ---
                const parts = monthId.split('-');
                const monthIndex = parseInt(parts[1]) - 1;
                const monthName = getMonthNameFromIndex(monthIndex);

                // --- 2. DATA FETCHING ---
                let weeksToProcess = [];
                
                if (weekId) {
                    const weekDocRef = doc(db, getUserPlansCollectionPath(), monthId, 'weeks', weekId);
                    const weekDoc = await getDoc(weekDocRef);
                    if (weekDoc.exists()) {
                        weeksToProcess.push({ id: weekId, data: weekDoc.data() });
                    }
                } else {
                    const monthDocRef = doc(db, getUserPlansCollectionPath(), monthId);
                    const weeksCollectionRef = collection(db, monthDocRef.path, 'weeks');
                    const weeksSnapshot = await getDocs(weeksCollectionRef);
                    weeksSnapshot.forEach(doc => weeksToProcess.push({ id: doc.id, data: doc.data() }));
                    weeksToProcess.sort((a, b) => a.id.localeCompare(b.id));
                }

                // --- 3. INITIALIZE COUNTERS ---
                let totalVocabCount = 0; 
                const weekCounts = {};   

                let hasVocab = false;

                for (const week of weeksToProcess) {
                    const weekData = week.data;
                    if (!weekData.days) continue;

                    let weekHasVocab = false;
                    let weekBufferHtml = ''; 
                    
                    if (!weekCounts[week.id]) weekCounts[week.id] = 0;

                    if (!weekId) {
                        weekBufferHtml += `<tr class="vocab-week-header"><td colspan="9">${week.id.replace('week', 'Week ')}</td></tr>`;
                    }

                    for (const day of weekData.days) {
                        let dayVocab = [];
                        
                        day.rows?.forEach(row => {
                            // --- FIX: Check if vocabData exists, ignore Subject Name ---
                            if (row.vocabData && row.vocabData.length > 0) {
                                const processed = preProcessVocab(row.vocabData);
                                dayVocab.push(...processed);
                                
                                // --- COUNTING LOGIC (WORDS ONLY) ---
                                processed.forEach(v => {
                                    // Count if the Word exists (matches the Table Logic)
                                    if (v.word && v.word.trim()) {
                                        totalVocabCount++;
                                        weekCounts[week.id]++;
                                    }
                                });
                                // -----------------------------------
                            }
                        });

                        if (dayVocab.length > 0) {
                            hasVocab = true;
                            weekHasVocab = true;

                            if (weekBufferHtml) {
                                html += weekBufferHtml;
                                weekBufferHtml = ''; 
                            }

                            html += `<tr class="vocab-day-header"><td colspan="9">Day ${day.dayNumber}</td></tr>`;

                            for (let i = 0; i < dayVocab.length; i += 3) {
                                const v1 = dayVocab[i];
                                const v2 = dayVocab[i+1];
                                const v3 = dayVocab[i+2];

                                html += `<tr class="vocab-data-row">
                                    <td>${escapeHtml(v1.word)}</td>
                                    <td>${escapeHtml(v1.banglaMeaning)}</td>
                                    <td class="vocab-col-divider">${escapeHtml(v1.synonym || '-')}</td>
                                    
                                    <td>${v2 ? escapeHtml(v2.word) : ''}</td>
                                    <td>${v2 ? escapeHtml(v2.banglaMeaning) : ''}</td>
                                    <td class="vocab-col-divider">${v2 ? escapeHtml(v2.synonym || '-') : ''}</td>

                                    <td>${v3 ? escapeHtml(v3.word) : ''}</td>
                                    <td>${v3 ? escapeHtml(v3.banglaMeaning) : ''}</td>
                                    <td>${v3 ? escapeHtml(v3.synonym || '-') : ''}</td>
                                </tr>`;
                            }
                        }
                    }
                }

                html += `</tbody></table>`;

                // --- 4. APPEND SUMMARY SECTION ---
                if (hasVocab) {
                    let weekSummaryHtml = Object.keys(weekCounts).sort().map(wId => {
                        // Only show weeks that have content
                        if (weekCounts[wId] > 0) {
                            const wLabel = wId.replace('week', 'Week-');
                            return `<div class="summary-line week-total">${wLabel}: ${weekCounts[wId]}</div>`;
                        }
                        return '';
                    }).join('');

                    html += `
                        <div class="vocab-summary-container">
                            <div class="summary-title">Total Vocabularies: ${totalVocabCount}</div>
                            <div class="summary-line month-total">Month: ${monthName} - ${totalVocabCount}</div>
                            <div class="week-breakdown">
                                ${weekSummaryHtml}
                            </div>
                        </div>
                    `;
                }

                if (!hasVocab) return ''; 
                return html;

            } catch (e) {
                console.error("Error building vocab table:", e);
                return '<p style="color:red; text-align:center;">Error loading vocabulary data.</p>';
            }
        }
		
        // Event Listener: Week Summary Print
        document.getElementById('print-week-summary-btn')?.addEventListener('click', async (e) => {
            const btn = e.currentTarget;
            
            if (btn.dataset.processing === "true") return; 
            btn.dataset.processing = "true";
            
            const monthId = btn.dataset.monthId;
            const weekId = btn.dataset.weekId;
            
            const originalIcon = btn.innerHTML;
            if (!originalIcon.includes('fa-print')) {
                 btn.innerHTML = `<i class="fas fa-print mr-1.5"></i> Print`; 
            }
            
            btn.innerHTML = `<i class="fas fa-spinner fa-spin mr-1.5"></i> Preparing...`;
            btn.disabled = true;
            
            try {
                let headerHTML = '';
                if (monthId && weekId) {
                    const parts = monthId.split('-');
                    const year = parts[0];
                    const monthIndex = parseInt(parts[1]) - 1;
                    const monthName = getMonthNameFromIndex(monthIndex);
                    const weekNum = weekId.replace('week', '').padStart(2, '0');

                    headerHTML += `
                        <div class="meta-info">
                            <div class="meta-item">Year: <span>${year}</span></div>
                            <div class="meta-item">Month: <span>${monthName}</span></div>
                            <div class="meta-item">Week: <span>${weekNum}</span></div>
                        </div>
                    `;
                }

                const activeUser = currentUser || auth.currentUser;
                if (activeUser) {
                    const userName = activeUser.displayName || 'Guest';
                    const userEmail = activeUser.email || '';
                    headerHTML += `
                        <div class="user-info-row">
                            <div>Name: <span>${escapeHtml(userName)}</span></div>
                            ${userEmail ? `<div>Email: <span>${escapeHtml(userEmail)}</span></div>` : ''}
                        </div>
                    `;
                }

                const vocabHtml = await fetchAndBuildVocabHtml(monthId, weekId);
                await printSummaryContent('week-summary-content', 'Weekly Study Summary', headerHTML, vocabHtml);
                
            } catch (error) {
                console.error(error);
                showCustomAlert("Failed to prepare print document.", "error");
            } finally {
                if (originalIcon.includes('fa-print')) {
                    btn.innerHTML = originalIcon;
                } else {
                    btn.innerHTML = `<i class="fas fa-print mr-1.5"></i> Print`;
                }
                btn.disabled = false;
                btn.dataset.processing = "false";
            }
        });

        // Event Listener: Month Summary Print
        document.getElementById('print-month-summary-btn')?.addEventListener('click', async (e) => {
            const btn = e.currentTarget;
            
            if (btn.dataset.processing === "true") return; 
            btn.dataset.processing = "true";
            
            const monthId = btn.dataset.monthId;
            
            const originalIcon = btn.innerHTML;
            if (!originalIcon.includes('fa-print')) {
                 btn.innerHTML = `<i class="fas fa-print mr-1.5"></i> Print`; 
            }
            
            btn.innerHTML = `<i class="fas fa-spinner fa-spin mr-1.5"></i> Preparing...`;
            btn.disabled = true;

            try {
                let headerHTML = '';
                if (monthId) {
                    const parts = monthId.split('-');
                    const year = parts[0];
                    const monthIndex = parseInt(parts[1]) - 1;
                    const monthName = getMonthNameFromIndex(monthIndex);

                    headerHTML += `
                        <div class="meta-info">
                            <div class="meta-item">Year: <span>${year}</span></div>
                            <div class="meta-item">Month: <span>${monthName}</span></div>
                        </div>
                    `;
                }

                const activeUser = currentUser || auth.currentUser;
                if (activeUser) {
                    const userName = activeUser.displayName || 'Guest';
                    const userEmail = activeUser.email || '';
                    headerHTML += `
                        <div class="user-info-row">
                            <div>Name: <span>${escapeHtml(userName)}</span></div>
                            ${userEmail ? `<div>Email: <span>${escapeHtml(userEmail)}</span></div>` : ''}
                        </div>
                    `;
                }

                const vocabHtml = await fetchAndBuildVocabHtml(monthId, null);
                await printSummaryContent('month-summary-content', 'Monthly Study Summary', headerHTML, vocabHtml);
                
            } catch (error) {
                console.error(error);
                showCustomAlert("Failed to prepare print document.", "error");
            } finally {
                if (originalIcon.includes('fa-print')) {
                    btn.innerHTML = originalIcon;
                } else {
                    btn.innerHTML = `<i class="fas fa-print mr-1.5"></i> Print`;
                }
                btn.disabled = false;
                btn.dataset.processing = "false";
            }
        });

        // --- END: PRINT FUNCTIONALITY ---
		
		
	
		
// --- BACKUP & RESTORE MANAGER (CLOUD & LOCAL) ---

const backupModal = document.getElementById('backup-restore-modal');
const tabBackup = document.getElementById('tab-btn-backup');
const tabRestore = document.getElementById('tab-btn-restore');
const contentBackup = document.getElementById('content-backup');
const contentRestore = document.getElementById('content-restore');

// Buttons
const backupDownloadBtn = document.getElementById('backup-download-btn');
const backupCloudBtn = document.getElementById('backup-cloud-btn');
const performRestoreFileBtn = document.getElementById('perform-restore-file-btn');
const refreshCloudListBtn = document.getElementById('refresh-cloud-backups-btn');
const restoreFileInput = document.getElementById('restore-file-input');
const cloudBackupList = document.getElementById('cloud-backup-list');
const lastBackupText = document.getElementById('last-backup-text');

// 1. Open Modal
document.getElementById('open-backup-modal-btn')?.addEventListener('click', () => {
    backupModal.style.display = 'block';
    updateLastBackupText();
});

function updateLastBackupText() {
    const lastDate = localStorage.getItem('cc_last_backup_date');
    if (lastDate) {
        const date = new Date(parseInt(lastDate));
        lastBackupText.textContent = `Last local backup: ${date.toLocaleDateString()} ${date.toLocaleTimeString()}`;
    } else {
        lastBackupText.textContent = "Last backup: Never";
    }
}

// 2. Tab Switching
tabBackup.addEventListener('click', () => {
    tabBackup.classList.add('active-tab-br');
    tabRestore.classList.remove('active-tab-br');
    contentBackup.classList.remove('hidden');
    contentRestore.classList.add('hidden');
});

tabRestore.addEventListener('click', () => {
    tabRestore.classList.add('active-tab-br');
    tabBackup.classList.remove('active-tab-br');
    contentRestore.classList.remove('hidden');
    contentBackup.classList.add('hidden');
    
    // Load cloud backups when tab opens
    loadCloudBackups();
});

refreshCloudListBtn.addEventListener('click', loadCloudBackups);

// --- HELPER: Generate Backup Data Object (With Progress Tracking) ---
async function generateBackupObject(onProgress = () => {}) {
    const userId = auth.currentUser.uid;
    const appId = "study-plan17";
    const plansCollectionPath = `artifacts/${appId}/users/${userId}/studyPlans`;
    
    const q = query(collection(db, plansCollectionPath), orderBy(documentId(), "asc"));
    const querySnapshot = await getDocsFromServer(q);
    
    const totalMonths = querySnapshot.size;
    const backupData = {};
    
    if (totalMonths === 0) {
        onProgress(100);
        return backupData;
    }

    let processedCount = 0;

    for (const docSnap of querySnapshot.docs) {
        const monthId = docSnap.id;
        const monthData = docSnap.data();
        
        const weeksCollectionRef = collection(db, docSnap.ref.path, 'weeks');
        const weeksQuerySnapshot = await getDocsFromServer(weeksCollectionRef);
        
        const weeksData = {};
        weeksQuerySnapshot.forEach(weekDoc => {
            weeksData[weekDoc.id] = weekDoc.data();
        });

        backupData[monthId] = {
            ...monthData,
            weeks: weeksData 
        };

        // Update Progress
        processedCount++;
        const percent = Math.round((processedCount / totalMonths) * 100);
        onProgress(percent);
    }
    return backupData;
}

// 3. ACTION: Download JSON File
backupDownloadBtn.addEventListener('click', async () => {
    if (!auth.currentUser) return;

    const originalText = backupDownloadBtn.innerHTML;
    backupDownloadBtn.innerHTML = `<i class="fas fa-spinner fa-spin mr-2"></i> 0%`; // Show text progress in button
    backupDownloadBtn.disabled = true;;

    try {
        const backupData = await generateBackupObject();
        const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(backupData, null, 2));
        const downloadAnchorNode = document.createElement('a');
        downloadAnchorNode.setAttribute("href", dataStr);
        downloadAnchorNode.setAttribute("download", "class_caddy_backup_" + new Date().toISOString().slice(0, 10) + ".json");
        document.body.appendChild(downloadAnchorNode);
        downloadAnchorNode.click();
        downloadAnchorNode.remove();
        
        localStorage.setItem('cc_last_backup_date', Date.now());
        updateLastBackupText();
        showCustomAlert("Backup downloaded successfully!", "success");

    } catch (error) {
        console.error("Export failed:", error);
        showCustomAlert("Export failed. Check console.", "error");
    } finally {
        backupDownloadBtn.innerHTML = originalText;
        backupDownloadBtn.disabled = false;
    }
});

// 4. SHARED FUNCTION: Perform Cloud Backup (With Progress Bar)
async function executeCloudBackup(isAuto = false) {
    if (!auth.currentUser) return;

    const btn = document.getElementById('backup-cloud-btn');
    
    // UI Elements for Progress
    const progressUI = document.getElementById('backup-progress-ui');
    const progressBar = document.getElementById('backup-progress-bar');
    const stepText = document.getElementById('backup-step-text');
    const percentText = document.getElementById('backup-percent-text');

    let originalText = "";
    
    // Helper to update the bar
    const updateProgress = (percent, message) => {
        if (progressBar) progressBar.style.width = `${percent}%`;
        if (percentText) percentText.textContent = `${percent}%`;
        if (stepText && message) stepText.textContent = message;
    };

    if (!isAuto && btn) {
        originalText = btn.innerHTML;
        btn.innerHTML = `<i class="fas fa-spinner fa-spin mr-2"></i> Processing...`;
        btn.disabled = true;
        
        // Show Progress Bar
        if (progressUI) {
            progressUI.classList.remove('hidden');
            updateProgress(0, "Starting...");
        }
    } else if (isAuto) {
        console.log("Triggering Cloud-Sync Auto Backup...");
    }

    try {
        const userId = auth.currentUser.uid;
        const appId = "study-plan17";
        const cloudBackupsRef = collection(db, `artifacts/${appId}/users/${userId}/cloudBackups`);

        // --- STEP 1: ENFORCE LIMIT (Quick check) ---
        if (!isAuto) updateProgress(5, "Checking storage...");
        
        const q = query(cloudBackupsRef, orderBy("timestamp", "asc"));
        const snapshot = await getDocsFromServer(q);

        let successMessage = isAuto ? "Automatic Backup Complete!" : "Backup saved to cloud successfully!";

        if (snapshot.size >= 10) { 
            if (!isAuto) updateProgress(10, "Cleaning old backups...");
            
            // We want to keep 9 old ones + 1 new one = 10 total.
            // So we delete (Total - 9).
            const numToDelete = snapshot.size - 9; 
            const batch = writeBatch(db);

            for (let i = 0; i < numToDelete; i++) {
                const oldDoc = snapshot.docs[i];
                if (oldDoc.data().isChunked) {
                    const partsRef = collection(db, oldDoc.ref.path, 'parts');
                    const partsSnap = await getDocsFromServer(partsRef);
                    partsSnap.forEach(part => batch.delete(part.ref));
                }
                batch.delete(oldDoc.ref);
            }
            await batch.commit();
            
            if (isAuto) successMessage = "Automatic Backup Complete! (Oldest removed)";
            else successMessage = "Backup saved! (Oldest backup removed to maintain limit)";
        }

        // --- STEP 2: GENERATE DATA (Reading takes the most time) ---
        // We map the generation progress (0-100) to the bar's (10-80) range
        
        const backupData = await generateBackupObject((genPercent) => {
            if (!isAuto) {
                // Scale 0-100 to 15-80
                const visualPercent = 15 + Math.round(genPercent * 0.65);
                updateProgress(visualPercent, `Gathering Data (${genPercent}%)`);
            }
        });

        const jsonString = JSON.stringify(backupData);
        const CHUNK_SIZE = 50000; 
        const noteText = isAuto ? "Auto-Backup (6h Cycle)" : "Manual Cloud Backup";

        // --- STEP 3: UPLOAD (Writing is fast, but we track it) ---
        if (!isAuto) updateProgress(85, "Uploading...");

        if (jsonString.length > CHUNK_SIZE) {
            // Large File (Chunked)
            const chunks = [];
            for (let i = 0; i < jsonString.length; i += CHUNK_SIZE) {
                chunks.push(jsonString.substring(i, i + CHUNK_SIZE));
            }

            if (!isAuto) updateProgress(90, `Uploading ${chunks.length} parts...`);

            // IMPORTANT: the index doc is created with uploadComplete:false,
            // then the chunk docs are written, then we flip uploadComplete
            // to true. If the old code marked a backup "done" (chunkCount:
            // 30) before the chunks actually existed, closing the tab or
            // losing network between those two writes left a backup that
            // LOOKS complete in the list but has an empty parts subcollection
            // -- exactly the "Unexpected end of JSON input" restore failure.
            // With the flag, an interrupted upload stays uploadComplete:false
            // forever, so restore/list code below can detect and skip it.
            const backupDocRef = await addDoc(cloudBackupsRef, {
                timestamp: Timestamp.now(),
                note: noteText,
                isChunked: true,
                chunkCount: chunks.length,
                totalSize: jsonString.length,
                uploadComplete: false
            });

            // Chunk writes are split into small groups instead of one giant
            // batch. A single writeBatch() commit is capped by Firestore at
            // roughly 10 MiB of total request payload -- for an account with
            // a lot of accumulated data (many months, dense vocab/notes
            // content, especially Bangla/Arabic text which takes ~3 bytes
            // per character in UTF-8), a handful of 200,000-char chunks can
            // already blow past that cap in one commit. That commit then
            // throws, gets caught below, and the index doc is left at
            // uploadComplete:false forever -- exactly "Upload never
            // finished". Writing a few chunks per batch keeps every single
            // commit small regardless of how much data the account has.
            const CHUNKS_PER_BATCH = 25;
            for (let i = 0; i < chunks.length; i += CHUNKS_PER_BATCH) {
                const batch = writeBatch(db);
                const group = chunks.slice(i, i + CHUNKS_PER_BATCH);
                group.forEach((chunk, offset) => {
                    const index = i + offset;
                    const chunkRef = doc(db, backupDocRef.path, 'parts', index.toString());
                    batch.set(chunkRef, { data: chunk, index: index });
                });
                await batch.commit();
                if (!isAuto) {
                    const done = Math.min(i + CHUNKS_PER_BATCH, chunks.length);
                    updateProgress(90, `Uploading part ${done}/${chunks.length}...`);
                }
            }

            // Chunks are confirmed on the server -- now finalize the index doc.
            await updateDoc(backupDocRef, { uploadComplete: true });

        } else {
            // Small File
            if (!isAuto) updateProgress(90, "Uploading...");
            await addDoc(cloudBackupsRef, {
                timestamp: Timestamp.now(),
                note: noteText,
                isChunked: false,
                data: jsonString
            });
        }

        // Finish
        if (!isAuto) updateProgress(100, "Complete!");
        
        // Tiny delay so user sees 100% before closing
        setTimeout(() => {
            localStorage.setItem('cc_last_cloud_backup_timestamp', Date.now());
            showCustomAlert(successMessage, "success");
            
            if (document.getElementById('backup-restore-modal').style.display === 'block') {
                document.getElementById('tab-btn-restore').click();
            }
            
            // Reset UI
            if (progressUI) progressUI.classList.add('hidden');
            if (!isAuto && btn) {
                btn.innerHTML = originalText;
                btn.disabled = false;
            }
        }, 600);

    } catch (error) {
        console.error("Cloud backup failed:", error);
        if (!isAuto) {
            updateProgress(0, "Failed");
            showCustomAlert("Cloud backup failed.", "error");
            btn.innerHTML = originalText;
            btn.disabled = false;
        }
    }
}

// Listener for Manual Click
backupCloudBtn.addEventListener('click', () => executeCloudBackup(false));


// --- 5. SMART SCHEDULER (UNIVERSAL 6-HOUR CYCLE) ---

const SIX_HOURS = 6 * 60 * 60 * 1000;
let _smartBackupTimerStarted = false; // guard against duplicate setInterval timers

async function initSmartCloudBackup() {
    const checkAndRun = async () => {
        if (!auth.currentUser) return;
        try {
            const appSettings = JSON.parse(localStorage.getItem('class_caddy_settings_v1') || '{}');
            if (appSettings.autoBackupEnabled === false) return;
        } catch (_) {}

        const userId = auth.currentUser.uid;
        const appId = "study-plan17";
        const cloudBackupsRef = collection(db, `artifacts/${appId}/users/${userId}/cloudBackups`);

        try {
            // Query the NEWEST backup (Ordered by timestamp DESCending).
            // IMPORTANT: read from the server, not the local cache -- a stale
            // cached read here was the reason auto-backups were being skipped
            // (it could see an old/missing backup record and either wrongly
            // think a recent backup already ran, or wrongly think none exist).
            const q = query(cloudBackupsRef, orderBy("timestamp", "desc")); 
            const snapshot = await getDocsFromServer(q);

            let shouldBackup = false;

            if (snapshot.empty) {
                console.log("No cloud backups found. Initializing first auto-backup.");
                shouldBackup = true;
            } else {
                // Skip past any failed/incomplete chunked backups (uploadComplete:false)
                // when deciding how "recent" the last backup was -- otherwise a failed
                // attempt still counts as "just backed up" and the scheduler waits
                // another 6h before trying again, repeating the same failure on a loop.
                const lastGoodDoc = snapshot.docs.find(d => !(d.data().isChunked && d.data().uploadComplete === false));

                if (!lastGoodDoc) {
                    console.log("No successful cloud backup found (all recent attempts failed). Retrying now.");
                    shouldBackup = true;
                } else {
                    const lastBackupDate = lastGoodDoc.data().timestamp.toDate();
                    const lastBackupTime = lastBackupDate.getTime();
                    const now = Date.now();

                    if ((now - lastBackupTime) > SIX_HOURS) {
                        console.log(`Last successful backup was ${lastBackupDate.toLocaleString()}. >6h ago. Triggering backup.`);
                        shouldBackup = true;
                    }
                }
            }

            if (shouldBackup) {
                executeCloudBackup(true); // Run Auto Backup
            }

        } catch (error) {
            console.error("Error checking backup status:", error);
        }
    };

    // 1. Check shortly after load (catches the "app was closed for >6h" case)
    setTimeout(checkAndRun, 5000);

    // 2. Check every 20 minutes while the app stays open, so a backup fires
    //    as soon as the 6-hour mark is crossed instead of waiting for the
    //    next full page load. Guarded so re-firing auth state doesn't stack
    //    up multiple overlapping intervals.
    if (!_smartBackupTimerStarted) {
        _smartBackupTimerStarted = true;
        setInterval(checkAndRun, 20 * 60 * 1000);
    }
}


// Hook into Auth State so it starts when user logs in
onAuthStateChanged(auth, (user) => {
    if (user) {
        initSmartCloudBackup();
    }
});

// --- 6. LOAD CLOUD BACKUPS (THE MISSING FUNCTION) ---
async function loadCloudBackups() {
    if (!auth.currentUser) return;
    
    cloudBackupList.innerHTML = '<p class="text-center text-gray-400 text-xs py-4"><i class="fas fa-spinner fa-spin mr-1"></i> Loading...</p>';
    
    try {
        const userId = auth.currentUser.uid;
        const appId = "study-plan17";
        const cloudBackupsRef = collection(db, `artifacts/${appId}/users/${userId}/cloudBackups`);
        
        // Order by newest first (read from server -- see note on stale cache reads above)
        const q = query(cloudBackupsRef, orderBy("timestamp", "desc"));
        const querySnapshot = await getDocsFromServer(q);
        
        if (querySnapshot.empty) {
            cloudBackupList.innerHTML = '<p class="text-center text-gray-400 text-xs py-4">No cloud backups found.</p>';
            return;
        }
        
        let html = '';
        querySnapshot.forEach(doc => {
            const backup = doc.data();
            const date = backup.timestamp ? backup.timestamp.toDate() : new Date();
            const dateStr = date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
            const timeStr = date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
            
            // Note handling
            const note = backup.note || "Manual Cloud Backup";
            const isIncomplete = backup.isChunked && backup.uploadComplete === false;
            const incompleteBadge = isIncomplete
                ? `<span class="text-xs text-red-500 font-semibold ml-2"><i class="fas fa-exclamation-triangle mr-1"></i>Upload never finished</span>`
                : '';
            
            html += `
            <div class="cloud-backup-card">
                <div>
                    <span class="backup-info-title"><i class="fas fa-clock text-gray-400 mr-1"></i> ${dateStr}</span>
                    <span class="backup-info-date">${timeStr} - ${note}</span>${incompleteBadge}
                </div>
                <div class="flex items-center">
                    <button class="restore-cloud-btn" onclick="restoreFromCloud('${doc.id}')" ${isIncomplete ? 'disabled title="This backup is incomplete and cannot be restored"' : ''}>
                        Restore
                    </button>
                </div>
            </div>`;
        });
        
        cloudBackupList.innerHTML = html;

    } catch (error) {
        console.error("Error loading cloud backups:", error);
        cloudBackupList.innerHTML = '<p class="text-center text-red-400 text-xs py-4">Error loading backups.</p>';
    }
}

// 7. ACTION: Restore From Cloud (The "Restore" button on card)
window.restoreFromCloud = async function(docId) {
    if (!confirm("WARNING: Restoring this backup will OVERWRITE your current study plan.\n\nAre you sure you want to proceed?")) {
        return;
    }
    
    showCustomAlert("Fetching backup...", "success");
    
    try {
        const userId = auth.currentUser.uid;
        const appId = "study-plan17";
        const docRef = doc(db, `artifacts/${appId}/users/${userId}/cloudBackups`, docId);
        const docSnap = await getDocFromServer(docRef);
        
        if (!docSnap.exists()) {
            showCustomAlert("Backup file not found.", "error");
            return;
        }
        
        const docData = docSnap.data();
        let finalJsonString = "";

        // --- CHECK FOR CHUNKS ---
        if (docData.isChunked) {
            // If this backup's upload never finished (tab closed / network
            // dropped mid-upload), its chunkCount says "complete" but the
            // parts subcollection may be empty or partial. Refuse early with
            // a clear message rather than crashing on JSON.parse below.
            if (docData.uploadComplete === false) {
                showCustomAlert("This backup never finished uploading and can't be restored. Please try an older backup from the list.", "error");
                return;
            }

            console.log(`Detected chunked backup (${docData.chunkCount} parts). Reassembling...`);
            
            // Fetch all parts from subcollection (server, not cache)
            const partsRef = collection(db, docRef.path, 'parts');
            const partsSnap = await getDocsFromServer(partsRef);

            // Integrity check: make sure every expected chunk actually came back.
            if (docData.chunkCount && partsSnap.size !== docData.chunkCount) {
                console.error(`Chunk mismatch: expected ${docData.chunkCount}, found ${partsSnap.size}.`);
                showCustomAlert(`This backup is incomplete (found ${partsSnap.size} of ${docData.chunkCount} parts) and can't be restored. Please try an older backup.`, "error");
                return;
            }
            
            // Sort by index to ensure correct order
            const parts = [];
            partsSnap.forEach(partDoc => {
                parts.push(partDoc.data());
            });
            parts.sort((a, b) => a.index - b.index);
            
            // Join them
            finalJsonString = parts.map(p => p.data).join('');
            
        } else {
            // Normal simple backup
            finalJsonString = docData.data;
        }
        
        const backupData = JSON.parse(finalJsonString);
        
        // Use the shared executor logic
        await executeRestore(backupData);
        
    } catch (error) {
        console.error("Restore from cloud failed:", error);
        showCustomAlert("Failed to restore. Data might be corrupt.", "error");
    }
};

// 8. ACTION: Restore From File (Existing Logic)
performRestoreFileBtn.addEventListener('click', () => {
    restoreFileInput.click();
});

restoreFileInput.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    if (!confirm("WARNING: This will OVERWRITE existing data.\n\nAre you sure?")) {
        restoreFileInput.value = '';
        return;
    }
    
    const reader = new FileReader();
    reader.onload = async (event) => {
        try {
            const jsonData = JSON.parse(event.target.result);
            await executeRestore(jsonData);
        } catch (e) {
            showCustomAlert("Invalid JSON file.", "error");
        } finally {
            restoreFileInput.value = '';
        }
    };
    reader.readAsText(file);
});

// --- SHARED RESTORE EXECUTOR ---
async function executeRestore(backupData) {
    const loadingOverlay = document.createElement('div');
    loadingOverlay.style.cssText = "position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(255,255,255,0.8);z-index:9999;display:flex;align-items:center;justify-content:center;flex-direction:column;";
    loadingOverlay.innerHTML = `<i class="fas fa-spinner fa-spin text-4xl text-emerald-600 mb-4"></i><h3 class="text-xl font-bold text-gray-700">Restoring Data...</h3><p class="text-gray-500">Please wait, do not close the page.</p>`;
    document.body.appendChild(loadingOverlay);

    try {
        const userId = auth.currentUser.uid;
        const appId = "study-plan17";
        const rootPath = `artifacts/${appId}/users/${userId}/studyPlans`;

        let totalMonths = 0;

        for (const monthId in backupData) {
            const fullMonthData = backupData[monthId];
            const weeksData = fullMonthData.weeks || {};
            delete fullMonthData.weeks;

            // Restore Month Doc
            const monthDocRef = doc(db, rootPath, monthId);
            await setDoc(monthDocRef, fullMonthData);

            // Restore Weeks
            for (const weekId in weeksData) {
                const weekDocRef = doc(db, rootPath, monthId, 'weeks', weekId);
                await setDoc(weekDocRef, weeksData[weekId]);
            }
            totalMonths++;
        }

        loadingOverlay.innerHTML = `<i class="fas fa-check-circle text-4xl text-emerald-600 mb-4"></i><h3 class="text-xl font-bold text-gray-700">Success!</h3>`;
        setTimeout(() => location.reload(), 1000);

    } catch (error) {
        console.error("Restore execution failed:", error);
        document.body.removeChild(loadingOverlay);
        showCustomAlert("Error restoring data.", "error");
    }
}
// --- END BACKUP MANAGER ---

// --- MASTER MCQ PRINT FUNCTIONALITY ---

// Helper to determine label type (Bangla vs English)
function getOptionLabel(index, text) {
    const banglaRegex = /[\u0980-\u09FF]/;
    const labelsBangla = ['ক', 'খ', 'গ', 'ঘ'];
    const labelsEnglish = ['a', 'b', 'c', 'd'];
    const plain = htmlToPlainText(text || '');
    
    if (banglaRegex.test(plain)) {
        return labelsBangla[index] || (index + 1);
    }
    return labelsEnglish[index] || (index + 1);
}

// 1. Build the HTML for Printing (GROUPED BY SUBJECT)
async function buildMasterMcqPrintHtml() {
    if (!auth.currentUser) return null;
    
    let html = '<div class="mcq-print-wrapper">';
    
    try {
        const userId = auth.currentUser.uid;
        const appId = "study-plan17";
        const plansCollectionPath = `artifacts/${appId}/users/${userId}/studyPlans`;
        
        const q = query(collection(db, plansCollectionPath), orderBy(documentId(), "asc"));
        const querySnapshot = await getDocs(q);

        if (querySnapshot.empty) return "<p>No MCQs found.</p>";

        for (const docSnap of querySnapshot.docs) {
            const monthId = docSnap.id;
            const monthData = docSnap.data();
            const monthName = monthData.monthName || monthId;

            let monthHeaderAdded = false;

            const weeksCollectionRef = collection(db, docSnap.ref.path, 'weeks');
            const weeksQuerySnapshot = await getDocs(weeksCollectionRef);
            
            const sortedWeeks = weeksQuerySnapshot.docs.sort((a, b) => a.id.localeCompare(b.id));

            for (const weekDoc of sortedWeeks) {
                const weekId = weekDoc.id;
                const weekData = weekDoc.data();
                if (!weekData.days) continue;

                for (const day of weekData.days) {
                    
                    // --- STEP 1: Group MCQs by Subject ---
                    const mcqsBySubject = {}; 
                    let hasMcqs = false;

                    day.rows?.forEach(row => {
                        if (row.mcqData && row.mcqData.length > 0) {
                            const subject = row.subject || "General";
                            if (!mcqsBySubject[subject]) {
                                mcqsBySubject[subject] = [];
                            }
                            mcqsBySubject[subject].push(...row.mcqData);
                            hasMcqs = true;
                        }
                    });

                    // --- STEP 2: Render ---
                    if (hasMcqs) {
                        if (!monthHeaderAdded) {
                            html += `<div class="print-month-header">${escapeHtml(monthName)}</div>`;
                            monthHeaderAdded = true;
                        }

                        // Start Day Group
                        html += `<div class="print-day-group">`;
                        html += `<div class="print-day-header">Week ${weekId.replace('week', '')} - Day ${day.dayNumber}</div>`;

                        // Loop through Subjects
                        for (const [subject, mcqs] of Object.entries(mcqsBySubject)) {
                            
                            // SUBJECT HEADER (Appears once per subject block)
                            html += `<div class="print-subject-header">${escapeHtml(subject)}</div>`;

                            // Loop through Questions for this Subject
                            mcqs.forEach((mcq, idx) => {
                                // Find correct answer label
                                const correctIndex = getCanonicalCorrectIndex(mcq);
                                const ansLabel = (correctIndex !== -1) 
                                    ? getOptionLabel(correctIndex, mcq.question) 
                                    : '?';

                                html += `
                                    <div class="print-mcq-item">
                                        <div class="print-q-text">
                                            <span class="q-num">${idx + 1}.</span> ${renderMcqFieldHtml(mcq, 'question')}
                                        </div>
                                        <div class="print-options-grid">
                                            ${(mcq.options || []).map((opt, i) => {
                                                const label = getOptionLabel(i, mcq.question);
                                                return `<div><span class="opt-label">${label}.</span> ${renderMcqFieldHtml(mcq, 'option', i)}</div>`;
                                            }).join('')}
                                        </div>
                                        <div class="print-ans-key">
                                            Correct: <b>${ansLabel}</b>
                                        </div>
                                    </div>
                                `;
                            });
                        }
                        html += `</div>`; // End Day Group
                    }
                }
            }
        }
    } catch (e) {
        console.error("Error building print HTML", e);
        return `<p>Error generating print layout.</p>`;
    }

    html += '</div>'; // End Wrapper
    return html;
}




// --- NEW MCQ STUDY CENTER LOGIC ---
const masterMcqMenuContent = document.getElementById('master-mcq-menu-content');
const mcqStudyModal = document.getElementById('mcq-study-modal');
const mcqStudyContent = document.getElementById('mcq-study-content');
const printStudyBtn = document.getElementById('print-study-mcq-btn');

// State to hold current view data for printing
let currentStudyViewData = null; 
let currentViewMcqData = null; // Stores data for the View Modal

// 1. Open the Menu
document.getElementById('show-master-mcq-btn').addEventListener('click', displayMcqMenu);

async function displayMcqMenu() {
    const masterMcqModal = document.getElementById('master-mcq-modal'); 
    
    if (!auth.currentUser) { showCustomAlert("Please log in."); return; }
    
    masterMcqModal.style.display = "block";
    masterMcqMenuContent.innerHTML = getListSkeleton();

    try {
        const userId = auth.currentUser.uid;
        const appId = "study-plan17";
        const q = query(collection(db, `artifacts/${appId}/users/${userId}/studyPlans`), orderBy(documentId(), "asc"));
        const querySnapshot = await getDocs(q);

        let html = '';
        let totalLifetimeMcqs = 0;
        let monthsHtml = '';

        for (const docSnap of querySnapshot.docs) {
            const monthId = docSnap.id;
            const monthData = docSnap.data();
            const monthName = monthData.monthName || monthId;
            
            // Fetch Weeks
            const weeksRef = collection(db, docSnap.ref.path, 'weeks');
            const weeksSnap = await getDocs(weeksRef);
            const sortedWeeks = weeksSnap.docs.sort((a, b) => a.id.localeCompare(b.id));

            let monthMcqCount = 0;
            let weeksHtml = '';

            for (const weekDoc of sortedWeeks) {
                const weekId = weekDoc.id;
                const weekData = weekDoc.data();
                if (!weekData.days) continue;

                let weekMcqCount = 0;
                let daysHtml = '';

                weekData.days.forEach(day => {
                    const subjectCounts = {};
                    let dayTotal = 0;

                    day.rows?.forEach(row => {
                        if (row.mcqData && row.mcqData.length > 0) {
                            const sub = row.subject || 'General';
                            if (!subjectCounts[sub]) subjectCounts[sub] = 0;
                            subjectCounts[sub] += row.mcqData.length;
                            dayTotal += row.mcqData.length;
                        }
                    });

                    if (dayTotal > 0) {
                        weekMcqCount += dayTotal;
                        const subjectBtns = Object.entries(subjectCounts).map(([sub, count]) => {
                            // FIX: Use data attributes instead of onclick
                            return `<button class="btn-mcq-subject" data-action="open-study" data-scope="subject" data-month-id="${monthId}" data-week-id="${weekId}" data-day-num="${day.dayNumber}" data-subject="${escapeHtml(sub)}">
                                ${escapeHtml(sub)} (${count})
                            </button>`;
                        }).join('');

                        daysHtml += `
                            <div class="ml-4 mb-2 border-l-2 border-gray-200 pl-3">
                                <div class="text-xs font-bold text-gray-400 mb-1">Day ${day.dayNumber}</div>
                                <div class="flex flex-wrap">${subjectBtns}</div>
                            </div>
                        `;
                    }
                });

                if (weekMcqCount > 0) {
                    monthMcqCount += weekMcqCount;
                    weeksHtml += `
                        <div class="mb-4">
                            <div class="flex items-center justify-between mb-2">
                                <span class="text-sm font-semibold text-indigo-600 uppercase tracking-wide">${weekId.replace('week', 'Week ')}</span>
                                <button class="btn-mcq-week" data-action="open-study" data-scope="week" data-month-id="${monthId}" data-week-id="${weekId}">
                                    Week Total (${weekMcqCount})
                                </button>
                            </div>
                            ${daysHtml}
                        </div>
                    `;
                }
            }

            if (monthMcqCount > 0) {
                totalLifetimeMcqs += monthMcqCount;
                monthsHtml += `
                    <div class="mcq-menu-section">
                        <div class="mcq-menu-header">
                            <span>${monthName}</span>
                            <button class="btn-mcq-month" style="width:auto; margin:0; padding:4px 10px; font-size:0.8rem;" data-action="open-study" data-scope="month" data-month-id="${monthId}">
                                Study Month (${monthMcqCount})
                            </button>
                        </div>
                        <div class="mcq-menu-body">
                            ${weeksHtml}
                        </div>
                    </div>
                `;
            }
        }

        if (totalLifetimeMcqs > 0) {
            html += `
                <button class="btn-mcq-all" data-action="open-study" data-scope="all">
                    <i class="fas fa-globe-asia mr-2"></i> Study All Lifetime MCQs (${totalLifetimeMcqs})
                </button>
            `;
        } else {
            html += `<p class="text-center text-gray-500">No MCQs found in your study plan.</p>`;
        }

        html += monthsHtml;
        masterMcqMenuContent.innerHTML = html;

    } catch (e) {
        console.error(e);
        masterMcqMenuContent.innerHTML = '<p class="text-red-500 text-center">Error loading menu.</p>';
    }
}

// --- NEW: Event Delegation for MCQ Repository ---
if (masterMcqMenuContent) {
    masterMcqMenuContent.addEventListener('click', (e) => {
        // Find the closest button with data-action="open-study"
        const btn = e.target.closest('[data-action="open-study"]');
        if (!btn) return;

        const ds = btn.dataset;
        
        // Convert dayNum to integer if it exists
        const dayNum = ds.dayNum ? parseInt(ds.dayNum) : null;
        
        // Call the study opener
        openMcqStudy(ds.scope, ds.monthId, ds.weekId, dayNum, ds.subject);
    });
}
// 2. Open Study Modal (Fetcher)
// 2. Open Study Modal (Fetcher)
window.openMcqStudy = async function(scope, monthId, weekId, dayNum, subject) {
    mcqStudyModal.style.display = 'block';
    mcqStudyContent.innerHTML = getCardSkeleton();
    
    // Setup Header
    const titleEl = document.getElementById('study-modal-title');
    const subEl = document.getElementById('study-modal-subtitle');
    const printBtn = document.getElementById('print-study-mcq-btn');

    if (scope === 'all') {
        titleEl.textContent = "Lifetime MCQ Collection";
        subEl.textContent = "All Questions";
        printBtn.style.display = 'none'; // Disable print for ALL
    } else if (scope === 'month') {
        titleEl.textContent = `Month: ${monthId}`;
        subEl.textContent = "All questions for this month";
        printBtn.style.display = 'inline-flex';
    } else if (scope === 'week') {
        titleEl.textContent = `Week: ${weekId} (${monthId})`;
        subEl.textContent = "All questions for this week";
        printBtn.style.display = 'inline-flex';
    } else if (scope === 'subject') {
        titleEl.textContent = `${subject}`;
        subEl.textContent = `Day ${dayNum} - ${weekId} - ${monthId}`;
        printBtn.style.display = 'inline-flex';
    }

    // Fetch Logic
    try {
        const userId = auth.currentUser.uid;
        const appId = "study-plan17";
        const plansCollectionPath = `artifacts/${appId}/users/${userId}/studyPlans`;
        
        let q;
        if (scope === 'all') {
            q = query(collection(db, plansCollectionPath), orderBy(documentId(), "asc"));
        } else {
            // For month/week/subject, we just start with the month
            q = query(collection(db, plansCollectionPath), where(documentId(), '==', monthId));
        }

        const querySnapshot = await getDocs(q);
        let finalMcqs = [];

        for (const docSnap of querySnapshot.docs) {
            const mId = docSnap.id;
            const weeksRef = collection(db, docSnap.ref.path, 'weeks');
            const weeksSnap = await getDocs(weeksRef);
            const sortedWeeks = weeksSnap.docs.sort((a, b) => a.id.localeCompare(b.id));

            for (const weekDoc of sortedWeeks) {
                const wId = weekDoc.id;
                if (scope === 'week' && wId !== weekId) continue;
                if (scope === 'subject' && wId !== weekId) continue;

                const weekData = weekDoc.data();
                if (!weekData.days) continue;

                weekData.days.forEach(day => {
                    if (scope === 'subject' && day.dayNumber !== dayNum) return;

                    day.rows?.forEach(row => {
                        if (row.mcqData && row.mcqData.length > 0) {
                            // FIX: Handle 'General' default if subject is empty
                            const rowSubject = row.subject || 'General';
                            if (scope === 'subject' && rowSubject !== subject) return;
                            
                            // Add Metadata to MCQ for display
                            row.mcqData.forEach(mcq => {
                                finalMcqs.push({
                                    ...mcq,
                                    meta: {
                                        day: day.dayNumber,
                                        week: wId,
                                        month: mId,
                                        subject: rowSubject
                                    }
                                });
                            });
                        }
                    });
                });
            }
        }

        currentStudyViewData = { scope, title: titleEl.textContent, mcqs: finalMcqs };
        renderStudyView(finalMcqs);

    } catch (e) {
        console.error(e);
        mcqStudyContent.innerHTML = '<p class="text-red-500">Error loading data.</p>';
    }
};

// 3. Render the Cards (Progressive batching + CSS var font scaling)
function renderStudyView(mcqs) {
    if (!mcqs || mcqs.length === 0) {
        mcqStudyContent.innerHTML = '<div class="text-center py-10 text-gray-500">No MCQs found here.</div>';
        return;
    }

    renderMcqsProgressively(mcqStudyContent, mcqs, { includeUserWrong: false });

    // Apply current settings immediately
    applySettingsToDom();
}

	// 5. NEW: Test Handler for Study View (UPDATED: Exits Fullscreen)
document.getElementById('test-study-mcq-btn').addEventListener('click', () => {
	isWeaknessTest = false;
    if (!currentStudyViewData || currentStudyViewData.mcqs.length === 0) {
        showCustomAlert("No MCQs available to test.", "error");
        return;
    }

    // --- FIX: Exit Fullscreen if active so Quiz Modal appears on top ---
    if (document.fullscreenElement) {
        if (document.exitFullscreen) document.exitFullscreen();
        else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
        else if (document.msExitFullscreen) document.msExitFullscreen();
    }

    // 2. Prepare data for the quiz function
    const mcqData = currentStudyViewData.mcqs;
    const title = currentStudyViewData.title;

    // 3. Set Global Quiz State
    currentMcqTarget = { 
        quizType: 'aggregated', 
        description: title 
    };
    
    window.currentQuizSubjectInfo = { 
        subjectName: "Study Mode", 
        topicDetail: title 
    };

    // 4. Initialize Quiz UI
    quizTitle.textContent = 'MCQ Quiz';
    
    // --- START: FIX FOR OVERLAPPING SCREENS ---
    quizModal.style.display = "block";
    
    // Force hide Main, Results, and Review screens
    quizMainScreen.classList.add('hidden');
    quizMainScreen.style.display = 'none';
    
    quizResultsScreen.classList.add('hidden');
    quizResultsScreen.style.display = 'none'; // Critical fix
    
    quizReviewScreen.classList.add('hidden');
    quizReviewScreen.style.display = 'none';

    // Show Start Screen
    quizStartScreen.classList.remove('hidden');
    quizStartScreen.style.display = '';
    // --- END: FIX FOR OVERLAPPING SCREENS ---
    
    // 5. Prepare Questions
    currentMcqData = mcqData;
    currentVocabData = null;
    const rawList = currentMcqData.map(mcq => cloneQuizQuestionWithProcessedOptions(mcq));
    currentSerialQuestions = rawList;
	currentQuizQuestions = (quizSettings.shuffleQuestions !== false)
        ? shuffleArray(rawList.map(q => ({ ...q })))
        : rawList.map(q => ({ ...q }));

    // 6. Calculate Time
    const totalQuestions = currentQuizQuestions.length;
    const totalTimeInSeconds = totalQuestions * quizSettings.timePerQuestion;

    // 7. Update Start Screen Text
const warningP = document.getElementById('quiz-total-time-warning');
                document.getElementById('display-total-time').textContent = formatTime(totalTimeInSeconds);
    warningP.style.display = 'block';
    
    quizStartMessage.textContent = `Ready to test yourself on ${totalQuestions} MCQs from: ${title}?`;
	window._pendingQuizQuestionCount = totalQuestions;
	updateQuizStartScreenUI(); // <--- Add this
    
    // 8. Attach Start Button
    quizStartBtn.classList.remove('hidden');
    const newStartBtn = quizStartBtn.cloneNode(true);
    quizStartBtn.parentNode.replaceChild(newStartBtn, quizStartBtn);
    newStartBtn.addEventListener('click', runQuizGame);
    quizStartBtn = newStartBtn;
});


// 4. Print Handler (Uses 'currentStudyViewData')
printStudyBtn.addEventListener('click', () => {
    if (!currentStudyViewData || currentStudyViewData.mcqs.length === 0) return;
    
    // Re-use the logic from the previous robust print function, but adapt data source
    // We create a temporary virtual structure to feed the print function
    
    const printWindow = window.open('', '', 'height=900,width=1200');
    if (!printWindow) {
        showCustomAlert("Please allow popups to print!", "error");
        return;
    }
    
    const styles = `
        ${getPrintRichHeadHtml()}
        <style>
            @page { size: A4; margin: 1cm; }
            body { font-family: 'Inter', 'Kalpurush', sans-serif; color: #1f2937; font-size: 11px; line-height: 1.3; }
            .mcq-print-wrapper { column-count: 2; column-gap: 2rem; column-rule: 1px solid #eee; }
            .print-header { column-span: all; text-align: center; margin-bottom: 20px; border-bottom: 2px solid #4f46e5; padding-bottom: 10px; }
            .print-mcq-item { break-inside: avoid; border: 1px solid #e5e7eb; border-radius: 6px; padding: 8px; margin-bottom: 8px; background: #fff; }
            .print-q-text { font-weight: 600; margin-bottom: 6px; }
            .q-num { color: #059669; margin-right: 4px; }
            .print-options-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; font-size: 10px; color: #4b5563; }
            .print-ans-key { text-align: right; margin-top: 6px; font-size: 10px; color: #059669; border-top: 1px dashed #f3f4f6; padding-top: 2px; }
            .print-note { margin-top: 4px; font-size: 10px; color: #1e3a8a; background: #eff6ff; padding: 4px 6px; border-radius: 4px; }
        </style>
    `;

    printWindow.document.write('<html><head><title>Study Print</title>' + styles + '</head><body>');
    printWindow.document.write(`
        <div class="print-header">
            <h1 style="margin:0; font-size:20px;">${escapeHtml(currentStudyViewData.title)}</h1>
            <p style="margin:5px 0; font-size:10px; color:#666;">Total Questions: ${currentStudyViewData.mcqs.length}</p>
        </div>
        <div class="mcq-print-wrapper">
    `);

    // Render Items
    currentStudyViewData.mcqs.forEach((mcq, idx) => {
        const correctIndex = getCanonicalCorrectIndex(mcq);
        const ansLabel = (correctIndex !== -1) ? getOptionLabel(correctIndex, mcq.question) : '?';
        const noteHtml = (mcq.noteHtml || mcq.note || mcq.explanationHtml || mcq.explanation)
            ? `<div class="print-note"><b>Explanation:</b> ${renderMcqFieldHtml(mcq, (mcq.noteHtml || mcq.note) ? 'note' : 'explanation')}</div>`
            : '';
        
        printWindow.document.write(`
            <div class="print-mcq-item">
                <div class="print-q-text">
                    <span class="q-num">${idx + 1}.</span> ${renderMcqFieldHtml(mcq, 'question')}
                </div>
                <div class="print-options-grid">
                    ${(mcq.options || []).map((opt, i) => `<div><b>${getOptionLabel(i, mcq.question)}.</b> ${renderMcqFieldHtml(mcq, 'option', i)}</div>`).join('')}
                </div>
                <div class="print-ans-key">Correct: <b>${ansLabel}</b></div>
                ${noteHtml}
            </div>
        `);
    });

    printWindow.document.write('</div></body></html>');
    printWindow.document.close();

    setTimeout(() => {
        printWindow.focus();
        printWindow.print();
    }, 1000);
});

// --- NEW: MCQ Full Screen Toggle Logic ---
const mcqFullscreenBtn = document.getElementById('mcq-fullscreen-btn');
const mcqStudyModalContent = document.querySelector('#mcq-study-modal .modal-content');

if (mcqFullscreenBtn && mcqStudyModalContent) {
    mcqFullscreenBtn.addEventListener('click', () => {
        if (!document.fullscreenElement) {
            // Enter Fullscreen
            if (mcqStudyModalContent.requestFullscreen) {
                mcqStudyModalContent.requestFullscreen();
            } else if (mcqStudyModalContent.webkitRequestFullscreen) { /* Safari */
                mcqStudyModalContent.webkitRequestFullscreen();
            } else if (mcqStudyModalContent.msRequestFullscreen) { /* IE11 */
                mcqStudyModalContent.msRequestFullscreen();
            }
        } else {
            // Exit Fullscreen
            if (document.exitFullscreen) {
                document.exitFullscreen();
            } else if (document.webkitExitFullscreen) { /* Safari */
                document.webkitExitFullscreen();
            } else if (document.msExitFullscreen) { /* IE11 */
                document.msExitFullscreen();
            }
        }
    });

    // Listen for fullscreen change events to update the icon
    const updateFullscreenIcon = () => {
        const icon = mcqFullscreenBtn.querySelector('i');
        if (document.fullscreenElement) {
            // We are in fullscreen: show "Compress" icon
            icon.classList.remove('fa-expand');
            icon.classList.add('fa-compress');
            mcqFullscreenBtn.title = "Exit Fullscreen";
            mcqFullscreenBtn.classList.add('text-indigo-600'); // Highlight active state
        } else {
            // We are normal: show "Expand" icon
            icon.classList.remove('fa-compress');
            icon.classList.add('fa-expand');
            mcqFullscreenBtn.title = "Enter Fullscreen";
            mcqFullscreenBtn.classList.remove('text-indigo-600');
        }
    };

    document.addEventListener('fullscreenchange', updateFullscreenIcon);
    document.addEventListener('webkitfullscreenchange', updateFullscreenIcon);
    document.addEventListener('msfullscreenchange', updateFullscreenIcon);
}

// --- VIEW MCQ MODAL BUTTON LISTENERS ---

// 1. Test Button (View MCQ Modal) - (UPDATED: Uses Correct Subject)
const viewMcqTestBtn = document.getElementById('view-mcq-test-btn');
isWeaknessTest = false;
if (viewMcqTestBtn) {
    viewMcqTestBtn.addEventListener('click', () => {
        if (!currentViewMcqData || !currentViewMcqData.mcqs.length) {
            showCustomAlert("No MCQs to test.", "error");
            return;
        }

        // --- Req 3 fix: the actual quiz-launch logic is moved into this
        // helper so we can guarantee it only runs *after* any fullscreen
        // element has fully exited. While a fullscreen element is active,
        // browsers render it in a special "top layer" above every other
        // element regardless of z-index, so opening the quiz modal before
        // the exit completes made it appear behind the View Qs modal.
        const openQuizFromViewMcq = () => {
            // Start Quiz with the data we just loaded
            const mcqData = currentViewMcqData.mcqs;
            const title = currentViewMcqData.title;

            // Set Quiz Context
            currentMcqTarget = { quizType: 'aggregated', description: title };

            // --- FIX: Use the actual subject we captured ---
            window.currentQuizSubjectInfo = { 
                subjectName: currentViewMcqData.subject || "Quick Test", 
                topicDetail: title 
            };

            // Init Quiz (Standard Force Hide Logic)
            quizTitle.textContent = 'MCQ Quiz';

            // --- Req 3 fix: force the quiz modal to the very end of <body>
            // and to a z-index above the View Qs modal every time, so it
            // always renders on top regardless of DOM order or any nested
            // stacking context (same pattern used for confirm-modal).
            document.body.appendChild(quizModal);
            quizModal.style.zIndex = '150';
            quizModal.style.display = "block";

            quizMainScreen.classList.add('hidden');
            quizMainScreen.style.display = 'none';

            quizResultsScreen.classList.add('hidden');
            quizResultsScreen.style.display = 'none';

            quizReviewScreen.classList.add('hidden');
            quizReviewScreen.style.display = 'none';

            quizStartScreen.classList.remove('hidden');
            quizStartScreen.style.display = '';

            currentMcqData = mcqData;
            currentVocabData = null;
            const rawList = currentMcqData.map(mcq => cloneQuizQuestionWithProcessedOptions(mcq));
            currentSerialQuestions = rawList;
            currentQuizQuestions = (quizSettings.shuffleQuestions !== false)
                ? shuffleArray(rawList.map(q => ({ ...q })))
                : rawList.map(q => ({ ...q }));

            const totalTime = currentQuizQuestions.length * quizSettings.timePerQuestion;
            const warningP = document.getElementById('quiz-total-time-warning');
            document.getElementById('display-total-time').textContent = formatTime(totalTime);
            warningP.style.display = 'block';

            quizStartMessage.textContent = `Ready to test yourself on ${currentQuizQuestions.length} MCQs?`;
            window._pendingQuizQuestionCount = currentQuizQuestions.length;
            updateQuizStartScreenUI(); // <--- Add this
            quizStartBtn.classList.remove('hidden');

            const newStartBtn = quizStartBtn.cloneNode(true);
            quizStartBtn.parentNode.replaceChild(newStartBtn, quizStartBtn);
            newStartBtn.addEventListener('click', runQuizGame);
            quizStartBtn = newStartBtn;
        };

        // Fix: Exit Fullscreen if active so Quiz Modal appears on top.
        // Wait for the exit to actually complete (fullscreenchange event,
        // with a small fallback timeout) before opening the quiz modal.
        if (document.fullscreenElement) {
            let launched = false;
            const launchOnce = () => {
                if (launched) return;
                launched = true;
                document.removeEventListener('fullscreenchange', launchOnce);
                document.removeEventListener('webkitfullscreenchange', launchOnce);
                document.removeEventListener('msfullscreenchange', launchOnce);
                openQuizFromViewMcq();
            };
            document.addEventListener('fullscreenchange', launchOnce);
            document.addEventListener('webkitfullscreenchange', launchOnce);
            document.addEventListener('msfullscreenchange', launchOnce);
            // Fallback in case the event doesn't fire for some reason
            setTimeout(launchOnce, 300);

            if (document.exitFullscreen) document.exitFullscreen();
            else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
            else if (document.msExitFullscreen) document.msExitFullscreen();
        } else {
            openQuizFromViewMcq();
        }
    });
}


// 2. Print Button
const viewMcqPrintBtn = document.getElementById('view-mcq-print-btn');
if (viewMcqPrintBtn) {
    viewMcqPrintBtn.addEventListener('click', () => {
        if (!currentViewMcqData || !currentViewMcqData.mcqs.length) return;
        
        const printWindow = window.open('', '', 'height=900,width=1200');
        if (!printWindow) {
            showCustomAlert("Please allow popups to print!", "error");
            return;
        }
        const styles = `
            ${getPrintRichHeadHtml()}
            <style>
                @page { size: A4; margin: 1cm; }
                body { font-family: 'Inter', 'Kalpurush', sans-serif; color: #1f2937; font-size: 11px; line-height: 1.3; }
                .mcq-print-wrapper { column-count: 2; column-gap: 2rem; column-rule: 1px solid #eee; }
                .print-header { column-span: all; text-align: center; margin-bottom: 20px; border-bottom: 2px solid #4f46e5; padding-bottom: 10px; }
                .print-mcq-item { break-inside: avoid; border: 1px solid #e5e7eb; border-radius: 6px; padding: 8px; margin-bottom: 8px; background: #fff; }
                .print-q-text { font-weight: 600; margin-bottom: 6px; }
                .q-num { color: #059669; margin-right: 4px; }
                .print-options-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; font-size: 10px; color: #4b5563; }
                .print-ans-key { text-align: right; margin-top: 6px; font-size: 10px; color: #059669; border-top: 1px dashed #f3f4f6; padding-top: 2px; }
                .print-note { margin-top: 4px; font-size: 10px; color: #1e3a8a; background: #eff6ff; padding: 4px 6px; border-radius: 4px; }
            </style>`;

        printWindow.document.write('<html><head><title>Print View</title>' + styles + '</head><body>');
        printWindow.document.write(`
            <div class="print-header">
                <h1 style="margin:0; font-size:20px;">${escapeHtml(currentViewMcqData.title)}</h1>
                <p style="margin:5px 0; font-size:10px; color:#666;">Total Questions: ${currentViewMcqData.mcqs.length}</p>
            </div>
            <div class="mcq-print-wrapper">
        `);

        currentViewMcqData.mcqs.forEach((mcq, idx) => {
            const correctIndex = getCanonicalCorrectIndex(mcq);
            const ansLabel = (correctIndex !== -1) ? getOptionLabel(correctIndex, mcq.question) : '?';
            const noteHtml = (mcq.noteHtml || mcq.note || mcq.explanationHtml || mcq.explanation)
                ? `<div class="print-note"><b>Explanation:</b> ${renderMcqFieldHtml(mcq, (mcq.noteHtml || mcq.note) ? 'note' : 'explanation')}</div>`
                : '';
            
            printWindow.document.write(`
                <div class="print-mcq-item">
                    <div class="print-q-text"><span class="q-num">${idx + 1}.</span> ${renderMcqFieldHtml(mcq, 'question')}</div>
                    <div class="print-options-grid">
                        ${(mcq.options || []).map((opt, i) => `<div><b>${getOptionLabel(i, mcq.question)}.</b> ${renderMcqFieldHtml(mcq, 'option', i)}</div>`).join('')}
                    </div>
                    <div class="print-ans-key">Correct: <b>${ansLabel}</b></div>
                    ${noteHtml}
                </div>
            `);
        });

        printWindow.document.write('</div></body></html>');
        printWindow.document.close();
        setTimeout(() => { printWindow.focus(); printWindow.print(); }, 1000);
    });
}

// 3. Full Screen Button
const viewMcqFullscreenBtn = document.getElementById('view-mcq-fullscreen-btn');
const viewMcqModalContent = document.querySelector('#view-mcq-modal .modal-content');

if (viewMcqFullscreenBtn && viewMcqModalContent) {
    viewMcqFullscreenBtn.addEventListener('click', () => {
        if (!document.fullscreenElement) {
            if (viewMcqModalContent.requestFullscreen) viewMcqModalContent.requestFullscreen();
            else if (viewMcqModalContent.webkitRequestFullscreen) viewMcqModalContent.webkitRequestFullscreen();
            else if (viewMcqModalContent.msRequestFullscreen) viewMcqModalContent.msRequestFullscreen();
        } else {
            if (document.exitFullscreen) document.exitFullscreen();
            else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
            else if (document.msExitFullscreen) document.msExitFullscreen();
        }
    });

    const updateViewFullscreenIcon = () => {
        const icon = viewMcqFullscreenBtn.querySelector('i');
        if (document.fullscreenElement) {
            icon.classList.remove('fa-expand'); icon.classList.add('fa-compress');
            viewMcqFullscreenBtn.title = "Exit Fullscreen";
            viewMcqFullscreenBtn.classList.add('text-indigo-600');
        } else {
            icon.classList.remove('fa-compress'); icon.classList.add('fa-expand');
            viewMcqFullscreenBtn.title = "Enter Fullscreen";
            viewMcqFullscreenBtn.classList.remove('text-indigo-600');
        }
    };
    document.addEventListener('fullscreenchange', updateViewFullscreenIcon);
    document.addEventListener('webkitfullscreenchange', updateViewFullscreenIcon);
    document.addEventListener('msfullscreenchange', updateViewFullscreenIcon);
}

// --- START: SETTINGS (DARK MODE & FONT SIZE) LOGIC ---

// --- START: GLOBAL SETTINGS SYNC & MODAL CONTROLS ---

// 1. Global State
let initialAppPreferences = {};
try { initialAppPreferences = JSON.parse(localStorage.getItem('class_caddy_settings_v1') || '{}'); } catch (_) {}
let globalSettings = {
    darkMode: ['light', 'dark', 'sepia', 'forest', 'midnight'].includes(initialAppPreferences.theme)
        ? ['dark', 'forest', 'midnight'].includes(initialAppPreferences.theme)
        : localStorage.getItem('class_caddy_theme') === 'dark' || document.documentElement.classList.contains('dark'),
    fontSize: initialAppPreferences.readingSize === 'large' ? 18 : initialAppPreferences.readingSize === 'medium' ? 16 : 14
};

// 2. Sync with Firebase on Login
function initSettingsSync(userId) {
    const settingsRef = doc(db, `artifacts/${appId}/users/${userId}/settings`, 'preferences');
    onSnapshot(settingsRef, (docSnap) => {
        if (docSnap.exists()) {
            const data = docSnap.data();
            const embedded = window.self !== window.top;
            // The React shell owns settings for embedded legacy pages and sends
            // each update over postMessage. A second Firestore listener here can
            // race that update when navigating between routes.
            if (!embedded && data.appSettings && typeof data.appSettings === 'object') {
                let localPrefs = {};
                try { localPrefs = JSON.parse(localStorage.getItem('class_caddy_settings_v1') || '{}'); } catch (_) {}
                const mergedSettings = { ...localPrefs, ...data.appSettings };
                delete mergedSettings.__classCaddyParentSync;
                localStorage.setItem('class_caddy_settings_v1', JSON.stringify(mergedSettings));
                const savedLanguage = ['bn', 'en'].includes(mergedSettings.language) ? mergedSettings.language : (['bn', 'en'].includes(localStorage.getItem('cc_home_lang')) ? localStorage.getItem('cc_home_lang') : 'en');
                mergedSettings.language = savedLanguage;
                localStorage.setItem('cc_home_lang', savedLanguage);
                window.dispatchEvent(new CustomEvent('classcaddy:settings-change', { detail: mergedSettings }));
            } else if (!embedded) {
                try {
                    const localPrefs = JSON.parse(localStorage.getItem('class_caddy_settings_v1') || '{}');
                    if (Object.keys(localPrefs).length) window._classCaddySaveAppSettings?.(localPrefs);
                } catch (_) {}
            }
            if (data.quizPreferences) localStorage.setItem('cc_quiz_settings', JSON.stringify(data.quizPreferences));
            if (data.examPreferences) localStorage.setItem('cc_new_exam_settings_v1', JSON.stringify(data.examPreferences));
            let effectiveAppSettings = data.appSettings;
            if (embedded) {
                try { effectiveAppSettings = JSON.parse(localStorage.getItem('class_caddy_settings_v1') || '{}'); } catch (_) { effectiveAppSettings = {}; }
            }
            const savedTheme = effectiveAppSettings?.theme;
            if (['light', 'dark', 'sepia', 'forest', 'midnight'].includes(savedTheme)) globalSettings.darkMode = ['dark', 'forest', 'midnight'].includes(savedTheme);
            else if (!embedded && data.darkMode !== undefined) globalSettings.darkMode = data.darkMode;
            const savedReadingSize = effectiveAppSettings?.readingSize;
            if (['small', 'medium', 'large'].includes(savedReadingSize)) globalSettings.fontSize = savedReadingSize === 'small' ? 14 : savedReadingSize === 'large' ? 18 : 16;
            else if (!embedded && data.fontSize !== undefined) globalSettings.fontSize = data.fontSize >= 18 ? 18 : data.fontSize <= 14 ? 14 : 14;
            applySettingsToDom();
            // Load saved daily goal from Firestore
            if (data.dailyGoalHours !== undefined) {
                saveGoalToStorage(data.dailyGoalHours); // cache locally for fast reads
                const input = document.getElementById('goal-hours-input');
                if (input) input.value = data.dailyGoalHours;
                checkAndUpdateStreak();
            }
        } else {
            setDoc(settingsRef, globalSettings, { merge: true });
        }
    });
}

async function exportFullUserBackup(userId) {
    const base = `artifacts/${appId}/users/${userId}`;
    const collections = {};
    for (const name of ['studyPlans', 'quizResults', 'examResults', 'reviewQuestions']) {
        const snapshot = await getDocs(collection(db, base, name));
        collections[name] = [];
        for (const item of snapshot.docs) {
            const row = { id: item.id, data: item.data() };
            if (name === 'studyPlans') {
                const weeks = await getDocs(collection(db, base, name, item.id, 'weeks'));
                row.weeks = weeks.docs.map((week) => ({ id: week.id, data: week.data() }));
            }
            collections[name].push(row);
        }
    }
    const settings = {};
    for (const id of ['preferences', 'examBookmarks']) {
        const snapshot = await getDoc(doc(db, base, 'settings', id));
        if (snapshot.exists()) settings[id] = snapshot.data();
    }
    return { collections, settings };
}

async function restoreFullUserBackup(userId, data) {
    const base = `artifacts/${appId}/users/${userId}`;
    let count = 0;
    for (const name of ['studyPlans', 'quizResults', 'examResults', 'reviewQuestions']) {
        const current = await getDocs(collection(db, base, name));
        for (const item of current.docs) {
            if (name === 'studyPlans') {
                const weeks = await getDocs(collection(db, base, name, item.id, 'weeks'));
                for (const week of weeks.docs) await deleteDoc(week.ref);
            }
            await deleteDoc(item.ref);
        }
        for (const row of (Array.isArray(data.collections?.[name]) ? data.collections[name] : [])) {
            if (!row || typeof row.id !== 'string' || !row.data || typeof row.data !== 'object') continue;
            await setDoc(doc(db, base, name, row.id), decodeBackupValue(row.data)); count += 1;
            for (const week of (name === 'studyPlans' && Array.isArray(row.weeks) ? row.weeks : [])) {
                if (week && typeof week.id === 'string' && week.data && typeof week.data === 'object') {
                    await setDoc(doc(db, base, name, row.id, 'weeks', week.id), decodeBackupValue(week.data)); count += 1;
                }
            }
        }
    }
    for (const [id, value] of Object.entries(data.settings || {})) {
        if (['preferences', 'examBookmarks'].includes(id) && value && typeof value === 'object') {
            await setDoc(doc(db, base, 'settings', id), decodeBackupValue(value)); count += 1;
        }
    }
    return count;
}

function decodeBackupValue(value) {
    if (value && value.__classCaddyTimestamp === true && Number.isFinite(value.seconds)) return Timestamp.fromMillis(value.seconds * 1000 + (Number(value.nanoseconds) || 0) / 1e6);
    if (Array.isArray(value)) return value.map(decodeBackupValue);
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, decodeBackupValue(item)]));
    return value;
}

// 3. Apply Settings to Screen
function applySettingsToDom() {
    let appPreferences = {};
    try { appPreferences = JSON.parse(localStorage.getItem('class_caddy_settings_v1') || '{}'); } catch (_) {}
    const theme = ['light', 'dark', 'sepia', 'forest', 'midnight'].includes(appPreferences.theme)
        ? appPreferences.theme : globalSettings.darkMode ? 'dark' : 'light';
    document.documentElement.dataset.theme = theme;
    document.documentElement.dataset.banglaFont = appPreferences.banglaFont || 'sans-serif';
    document.documentElement.dataset.readingSize = ['small', 'medium', 'large'].includes(appPreferences.readingSize) ? appPreferences.readingSize : 'small';
    document.documentElement.dataset.reduceMotion = String(appPreferences.reduceMotion === true);
    const savedLanguage = localStorage.getItem('cc_home_lang');
    const language = ['bn', 'en'].includes(appPreferences.language) ? appPreferences.language : (['bn', 'en'].includes(savedLanguage) ? savedLanguage : 'en');
    document.documentElement.dataset.language = language;
    document.documentElement.lang = language;
    const darkTheme = ['dark', 'forest', 'midnight'].includes(theme);
    if (darkTheme) {
        document.body.classList.add('dark-mode');
        document.documentElement.classList.add('dark');
        document.documentElement.style.backgroundColor = theme === 'forest' ? '#10251f' : theme === 'midnight' ? '#080d1c' : '#0f172a';
        document.documentElement.style.colorScheme = 'dark';
        localStorage.setItem('class_caddy_theme', 'dark');
    } else {
        document.body.classList.remove('dark-mode');
        document.documentElement.classList.remove('dark');
        document.documentElement.style.backgroundColor = theme === 'sepia' ? '#f4ecd8' : '#f8fafc';
        document.documentElement.style.colorScheme = 'light';
        localStorage.setItem('class_caddy_theme', 'light');
    }
    updateAllChartsTheme();

    // Font Size (Set CSS variable on containers instead of mutating hundreds of cards)
    ['mcq-study-content', 'view-mcq-content'].forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            el.style.setProperty('--cc-reader-font-size', `${globalSettings.fontSize}px`);
            el.style.fontSize = `${globalSettings.fontSize}px`;
        }
    });

    // Update Input Boxes
    document.querySelectorAll('#mcq-font-input, #view-mcq-font-input').forEach(inp => inp.value = globalSettings.fontSize);
}

window.addEventListener('classcaddy:settings-change', (event) => {
    if (!event.detail || typeof event.detail !== 'object') return;
    let current = {};
    try { current = JSON.parse(localStorage.getItem('class_caddy_settings_v1') || '{}'); } catch (_) {}
    const settings = { ...current, ...event.detail };
    delete settings.__classCaddyParentSync;
    localStorage.setItem('class_caddy_settings_v1', JSON.stringify(settings));
    if (['light', 'dark', 'sepia', 'forest', 'midnight'].includes(settings.theme)) globalSettings.darkMode = ['dark', 'forest', 'midnight'].includes(settings.theme);
    globalSettings.fontSize = settings.readingSize === 'large' ? 18 : settings.readingSize === 'medium' ? 16 : 14;
    applySettingsToDom();
});


// 4. Save Settings
async function saveUserPreferences() {
    if (!auth.currentUser) return;
    const settingsRef = doc(db, `artifacts/${appId}/users/${auth.currentUser.uid}/settings`, 'preferences');
    setDoc(settingsRef, globalSettings, { merge: true }).catch(e => console.error("Settings save error:", e));
}

// 5. Global Dark Mode Button Listener
const globalDarkBtn = document.getElementById('global-dark-mode-btn');
if (globalDarkBtn) {
    globalDarkBtn.addEventListener('click', () => {
        globalSettings.darkMode = !globalSettings.darkMode;
        applySettingsToDom();
        saveUserPreferences();
    });
}

// 6. Modal Settings Listeners (Settings Button + Font Size)
function attachSettingsListeners(ids) {
    const settingsBtn = document.getElementById(ids.btn);
    const panel = document.getElementById(ids.panel);
    const fontInc = document.getElementById(ids.fontInc);
    const fontDec = document.getElementById(ids.fontDec);
    const fontInput = document.getElementById(ids.fontInput);

    if (!settingsBtn || !panel) return;

    // Open/Close Panel (UPDATED: Using addEventListener)
    settingsBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        panel.classList.toggle('active');
    });

    // Close when clicking outside
    document.addEventListener('click', (e) => {
        if (panel.classList.contains('active') && !panel.contains(e.target) && e.target !== settingsBtn) {
            panel.classList.remove('active');
        }
    });

    // Font Size Logic
    const changeFont = (newSize) => {
        if (newSize >= 10 && newSize <= 30) {
            globalSettings.fontSize = newSize;
            applySettingsToDom();
            saveUserPreferences();
        }
    };

    if (fontInc) fontInc.addEventListener('click', (e) => { 
        e.stopPropagation(); 
        changeFont(globalSettings.fontSize + 1); 
    });
    
    if (fontDec) fontDec.addEventListener('click', (e) => { 
        e.stopPropagation(); 
        changeFont(globalSettings.fontSize - 1); 
    });
    
    if (fontInput) fontInput.addEventListener('change', (e) => {
        changeFont(parseInt(e.target.value));
    });
}

// Initialize Listeners
attachSettingsListeners({ btn: 'mcq-settings-btn', panel: 'mcq-settings-panel', fontInc: 'mcq-font-inc', fontDec: 'mcq-font-dec', fontInput: 'mcq-font-input' });
attachSettingsListeners({ btn: 'view-mcq-settings-btn', panel: 'view-mcq-settings-panel', fontInc: 'view-mcq-font-inc', fontDec: 'view-mcq-font-dec', fontInput: 'view-mcq-font-input' });

// --- END: GLOBAL SETTINGS SYNC & MODAL CONTROLS ---



// --- AUTOMATIC BODY SCROLL LOCK ---
// Prevents background scrolling when any modal is open

const scrollLockObserver = new MutationObserver(() => {
    let isAnyModalOpen = false;
    
    // Check every modal to see if any are visible
    document.querySelectorAll('.modal').forEach(modal => {
        const style = window.getComputedStyle(modal);
        if (style.display !== 'none') {
            isAnyModalOpen = true;
        }
    });
    
    // If any modal is open, freeze the body. Otherwise, unfreeze.
    document.body.style.overflow = isAnyModalOpen ? 'hidden' : '';
});

// Start watching all modals for style/class changes
/* ================================================================
   STREAK TRACKER & DAILY GOAL WIDGET
   ================================================================
   Reads study time directly from the real study-plan data model
   instead of scraping a DOM element: for every "day" entry across
   ALL months/years the user has ever created, it sums that day's
   timer total + all of its row timers, live (via getTimerLiveValues,
   so a timer that is currently running is included). This is kept
   in sync every second by a call from tickAllTimers() above.

   UNIVERSAL (cross-month/cross-year) DATA SOURCE
   ------------------------------------------------
   window._allPlanDaysCache holds a flat array of every plan day
   across every month/year: [{ monthId, weekId, dayIndex, dayData }, ...]
   - It is fully (re)populated once per login by refreshAllPlanDaysCache(),
     which reads every month document (and its weeks) from Firestore.
   - It is kept fresh for the month currently on screen via
     _mergeMonthIntoAllPlanDaysCache(), called whenever that month's
     data changes locally (new day added, snapshot update, etc.),
     so no extra Firestore reads are needed just to see live timers.
   - Streak/best-streak/today's-progress are all computed from this
     universal, chronologically-sorted list, so the streak now spans
     every month and year the user has added — not just the month
     that happens to be open in the UI.
   ================================================================ */

// Storage keys are user-specific to prevent data leaking between accounts
function _streakKey()  { const uid = window._currentUserId || 'guest'; return 'studyStreak_v1_' + uid; }
function _goalKey()    { const uid = window._currentUserId || 'guest'; return 'studyDailyGoal_v1_' + uid; }
function _historyKey() { const uid = window._currentUserId || 'guest'; return 'studyDayHistory_v1_' + uid; }

// ---------------------------------------------------------------
// UNIVERSAL (ALL MONTHS / ALL YEARS) PLAN-DAY CACHE
// ---------------------------------------------------------------
// Flat list of every plan day the user has ever added, across every
// month document in Firestore: [{ monthId, weekId, dayIndex, dayData }]
window._allPlanDaysCache = window._allPlanDaysCache || null;
let _isFetchingAllPlanDays = false;

// Replace all entries belonging to one month with a fresh copy taken
// from that month's locally-loaded weeksData (no Firestore read needed —
// used to keep the currently-open month live without refetching everything).
function _mergeMonthIntoAllPlanDaysCache(monthId, weeksData) {
    if (!monthId || !weeksData) return;
    if (!window._allPlanDaysCache) window._allPlanDaysCache = [];
    window._allPlanDaysCache = window._allPlanDaysCache.filter(d => d.monthId !== monthId);
    Object.keys(weeksData).forEach(weekId => {
        (weeksData[weekId]?.days || []).forEach((dayData, dayIndex) => {
            if (dayData) window._allPlanDaysCache.push({ monthId, weekId, dayIndex, dayData });
        });
    });
}
window._mergeMonthIntoAllPlanDaysCache = _mergeMonthIntoAllPlanDaysCache;

// Fetches EVERY month document (and its weeks subcollection) the user
// has ever created, so the streak can count across all months/years.
async function fetchAllPlanDaysAcrossMonths() {
    try {
        if (typeof userId === 'undefined' || !userId) return null;
        const plansPath = getUserPlansCollectionPath();
        const monthsQuery = query(collection(db, plansPath), orderBy(documentId(), "asc"));
        const monthsSnap = await getDocs(monthsQuery);

        const allDays = [];
        for (const monthDoc of monthsSnap.docs) {
            const monthId = monthDoc.id;
            const weeksRef = collection(db, monthDoc.ref.path, 'weeks');
            const weeksSnap = await getDocs(weeksRef);
            weeksSnap.forEach(weekDoc => {
                const weekId = weekDoc.id;
                const weekData = weekDoc.data();
                (weekData?.days || []).forEach((dayData, dayIndex) => {
                    if (dayData) allDays.push({ monthId, weekId, dayIndex, dayData });
                });
            });
        }
        return allDays;
    } catch (error) {
        console.error("Error fetching all months for universal streak:", error);
        return null;
    }
}

// Refreshes window._allPlanDaysCache from Firestore (full history) and
// re-renders the widget once done. Safe to call multiple times — guarded
// against overlapping fetches.
async function refreshAllPlanDaysCache() {
    if (_isFetchingAllPlanDays) return;
    _isFetchingAllPlanDays = true;
    const days = await fetchAllPlanDaysAcrossMonths();
    _isFetchingAllPlanDays = false;
    if (days) {
        window._allPlanDaysCache = days;
        if (typeof checkAndUpdateStreak === 'function') checkAndUpdateStreak();
    }
}
window._refreshAllPlanDaysCache = refreshAllPlanDaysCache;

// Returns every known plan day, sorted chronologically by monthId (which
// sorts correctly as "YYYY-MM"), then weekId, then dayIndex — i.e. the
// true chronological order across all months and years.
function _getUniversalSortedPlanDays() {
    let list;
    if (window._allPlanDaysCache && window._allPlanDaysCache.length > 0) {
        list = window._allPlanDaysCache.slice();
    } else {
        // Full history hasn't loaded yet — fall back to whatever month is
        // currently open so the widget still shows something meanwhile.
        list = [];
        const _cache = (typeof window !== 'undefined' && window._weeksCache) ? window._weeksCache : {};
        const monthId = window._currentMonthId || '';
        Object.keys(_cache).sort().forEach(weekId => {
            (_cache[weekId]?.days || []).forEach((dayData, dayIndex) => {
                if (dayData) list.push({ monthId, weekId, dayIndex, dayData });
            });
        });
    }
    list.sort((a, b) => {
        if (a.monthId !== b.monthId) return a.monthId < b.monthId ? -1 : 1;
        if (a.weekId !== b.weekId) return a.weekId < b.weekId ? -1 : 1;
        return a.dayIndex - b.dayIndex;
    });
    return list;
}

// ---------------------------------------------------------------
// UTILITY: get today's date string "YYYY-MM-DD"
// ---------------------------------------------------------------
function getTodayDateStr() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}

// ---------------------------------------------------------------
// UTILITY: get date string for N days ago
// ---------------------------------------------------------------
function getDateStrOffset(daysAgo) {
    const d = new Date();
    d.setDate(d.getDate() - daysAgo);
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}

// ---------------------------------------------------------------
// UTILITY: short day label "Mon", "Tue" etc.
// ---------------------------------------------------------------
function getShortDayLabel(dateStr) {
    const days = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
    const d = new Date(dateStr + 'T00:00:00');
    return days[d.getDay()];
}

// ---------------------------------------------------------------
// READ STUDY TIME — sums live timer totals for every plan "day"
// (across all weeks of the currently loaded month) whose assigned
// date matches today's calendar date.
// ---------------------------------------------------------------
// Returns { monthId, weekId, dayIndex, dayData } for the very last plan day
// the user has added across ALL months/years, in true chronological order.
function getLastPlanDayInfo() {
    const allPlanDays = _getUniversalSortedPlanDays();
    if (allPlanDays.length === 0) return null;
    return allPlanDays[allPlanDays.length - 1];
}

function getTodayStudiedMinutes() {
    const _tlv = (typeof window !== 'undefined' && window._getTimerLiveValues) ? window._getTimerLiveValues : () => ({ session: 0, total: 0 });
    const info = getLastPlanDayInfo();
    if (!info) return 0;
    const dayData = info.dayData;
    let totalSeconds = _tlv(dayData.dayTimer).total;
    (dayData.rows || []).forEach(row => {
        totalSeconds += _tlv(row.timer).total;
    });
    return Math.floor(totalSeconds / 60);
}

// ---------------------------------------------------------------
// FORMAT minutes → "Xh Ym"
// ---------------------------------------------------------------
function formatMinutes(totalMin) {
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    if (h > 0 && m > 0) return `${h}h ${m}m`;
    if (h > 0) return `${h}h`;
    return `${m}m`;
}

// ---------------------------------------------------------------
// LOAD / SAVE helpers
// ---------------------------------------------------------------
function loadStreakData() {
    try {
        const raw = localStorage.getItem(_streakKey());
        return raw ? JSON.parse(raw) : { current: 0, best: 0, lastGoalMetDate: null };
    } catch { return { current: 0, best: 0, lastGoalMetDate: null }; }
}

function saveStreakData(data) {
    localStorage.setItem(_streakKey(), JSON.stringify(data));
}

function loadGoal() {
    const raw = localStorage.getItem(_goalKey());
    return raw ? parseFloat(raw) : 5; // default 5 hours
}

function saveGoalToStorage(hours) {
    localStorage.setItem(_goalKey(), String(hours));
}

function loadHistory() {
    try {
        const raw = localStorage.getItem(_historyKey());
        return raw ? JSON.parse(raw) : {};
    } catch { return {}; }
}

function saveHistory(hist) {
    localStorage.setItem(_historyKey(), JSON.stringify(hist));
}

// ---------------------------------------------------------------
// CORE LOGIC: check today and update streak
// Called on load and every second via tickAllTimers().
// ---------------------------------------------------------------
function checkAndUpdateStreak() {
    const goalHours = loadGoal();
    const goalMinutes = Math.round(goalHours * 60);
    const goalSeconds = Math.round(goalHours * 3600);
    const _tlv = (typeof window !== 'undefined' && window._getTimerLiveValues) ? window._getTimerLiveValues : () => ({ session: 0, total: 0 });

    // Build an ordered list of ALL plan days across every month AND year
    // the user has ever added (universal, not limited to the open month).
    const allPlanDays = _getUniversalSortedPlanDays(); // [{monthId, weekId, dayIndex, dayData}]

    // Build history: one entry per plan day, keyed by "monthId:weekId:dayIndex"
    const hist = {};
    allPlanDays.forEach(({ monthId, weekId, dayIndex, dayData }) => {
        let secs = _tlv(dayData.dayTimer).total;
        (dayData.rows || []).forEach(row => { secs += _tlv(row.timer).total; });
        const studiedMin = Math.floor(secs / 60);
        const goalMet = goalSeconds > 0 && secs >= goalSeconds;
        const key = `${monthId}:${weekId}:${dayIndex}`;
        hist[key] = { studied: studiedMin, goalMet, date: dayData.date || '' };
    });

    // Last plan day (across ALL months/years) = "today" for the widget
    const studiedMinutes = allPlanDays.length > 0
        ? hist[`${allPlanDays[allPlanDays.length-1].monthId}:${allPlanDays[allPlanDays.length-1].weekId}:${allPlanDays[allPlanDays.length-1].dayIndex}`]?.studied || 0
        : 0;

    // Count consecutive streak:
    // - The last plan day is excluded UNLESS it has already met the goal.
    //   (It gets a grace period — not meeting goal yet doesn't break streak.)
    // - If a new day is added, the previously-last day becomes a regular day
    //   and will break the streak if its goal wasn't met.
    // - This now walks backwards through EVERY month/year in order, so a
    //   streak keeps counting seamlessly across a month or year boundary.
    let currentStreak = 0;
    const lastIdx = allPlanDays.length - 1;
    for (let i = lastIdx; i >= 0; i--) {
        const { monthId, weekId, dayIndex } = allPlanDays[i];
        const entry = hist[`${monthId}:${weekId}:${dayIndex}`];
        const isLastDay = i === lastIdx;
        if (entry && entry.goalMet) {
            // Goal met — always counts
            currentStreak++;
        } else if (isLastDay) {
            // Last day, goal not yet met — skip it (grace period), don't break streak
            continue;
        } else {
            // Past day that didn't meet goal — streak broken
            break;
        }
    }

    // Recalculate best streak from scratch (scan ALL plan days across every
    // month/year for the longest consecutive run). Same rule: last day only
    // counts if goal met.
    let bestStreak = 0;
    let runLength = 0;
    for (let i = 0; i < allPlanDays.length; i++) {
        const { monthId, weekId, dayIndex } = allPlanDays[i];
        const entry = hist[`${monthId}:${weekId}:${dayIndex}`];
        const isLastPlanDay = i === allPlanDays.length - 1;
        if (entry && entry.goalMet) {
            runLength++;
            if (runLength > bestStreak) bestStreak = runLength;
        } else if (isLastPlanDay) {
            // Last day not yet met — don't reset the run (grace period)
        } else {
            runLength = 0;
        }
    }

    const streak = loadStreakData();
    streak.current = currentStreak;
    streak.best = bestStreak;
    saveStreakData(streak);

    renderWidget(studiedMinutes, goalMinutes, streak, hist);
}

// ---------------------------------------------------------------
// RENDER: update all DOM elements
// ---------------------------------------------------------------
function renderWidget(studiedMin, goalMin, streak, hist) {
    // Hide skeleton loaders now that real data is ready
    const skelDots = document.getElementById('streak-skeleton-dots');
    if (skelDots) skelDots.style.display = 'none';
    const skelBar = document.getElementById('goal-progress-skeleton');
    if (skelBar) skelBar.style.display = 'none';

    // --- Streak number ---
    const numEl = document.getElementById('streak-number');
    const bestEl = document.getElementById('streak-best-badge');
    if (numEl) {
        numEl.textContent = streak.current;
        numEl.className = 'streak-number' + (streak.current === 0 ? ' streak-zero' : '');
    }
    if (bestEl) bestEl.textContent = `Best: ${streak.best}`;

    // --- Progress bar ---
    const pct = goalMin > 0 ? Math.min((studiedMin / goalMin) * 100, 100) : 0;
    const bar = document.getElementById('goal-progress-bar');
    if (bar) {
        bar.style.width = pct + '%';
        bar.className = 'goal-progress-bar-fill' +
            (pct >= 100 ? ' goal-hit' : '') +
            (studiedMin > goalMin * 1.05 ? ' goal-over' : '');
    }

    // --- Progress title: show last plan day's date ---
    const titleEl = document.getElementById('goal-progress-title');
    if (titleEl) {
        const lastInfo = getLastPlanDayInfo();
        if (lastInfo && lastInfo.dayData && lastInfo.dayData.date) {
            const d = new Date(lastInfo.dayData.date + 'T00:00:00');
            const todayStr = getTodayDateStr();
            if (lastInfo.dayData.date === todayStr) {
                titleEl.textContent = `Day ${(lastInfo.dayIndex + 1)} — Today's progress`;
            } else {
                const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
                titleEl.textContent = `Day ${(lastInfo.dayIndex + 1)} — ${d.getDate()} ${months[d.getMonth()]}`;
            }
        } else {
            titleEl.textContent = "Today's progress";
        }
    }

    // --- Status text ---
    const statusEl = document.getElementById('goal-progress-status');
    if (statusEl) {
        const studiedEl = document.getElementById('goal-time-studied');
        const ofTextEl = document.getElementById('goal-of-text');
        if (goalMin > 0) {
            if (studiedEl) studiedEl.textContent = formatMinutes(studiedMin);
            if (ofTextEl) {
                const goalLabel = formatMinutes(goalMin);
                if (studiedMin >= goalMin) {
                    ofTextEl.innerHTML = ` / ${goalLabel} — <span class="goal-complete-text"><i class="fas fa-trophy text-amber-400 mr-1"></i> Goal complete!</span>`;
                } else {
                    ofTextEl.textContent = ` / ${goalLabel} goal`;
                }
            }
        } else {
            statusEl.textContent = 'No goal set — enter hours above';
        }
    }

    // --- Plan-day dots: Today is always centered, with the 3 most
    // recent previous plan days on the left and 3 upcoming (not yet
    // created) days on the right. Pulls from the universal cross-month
    // plan-day list so this works seamlessly across week/month/year
    // boundaries, not just within the currently-open week.
    const dotsContainer = document.getElementById('streak-days-row');
    if (!dotsContainer) return;
    dotsContainer.innerHTML = '';

    const _tlv2 = (typeof window !== 'undefined' && window._getTimerLiveValues) ? window._getTimerLiveValues : () => ({ session: 0, total: 0 });
    const goalHours = loadGoal();
    const goalSeconds = Math.round(goalHours * 3600);
    const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    const weekdayNames = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];

    const allDaysForDots = (typeof _getUniversalSortedPlanDays === 'function') ? _getUniversalSortedPlanDays() : [];
    if (allDaysForDots.length === 0) return; // nothing to show yet

    const todayDotIdx = allDaysForDots.length - 1; // last added plan day = "Today"
    const todayDayData = allDaysForDots[todayDotIdx].dayData;

    // Used to label future/missing slots with a real calendar date when
    // we know today's actual date (e.g. "Thu (2 Jul)") instead of blanks.
    let baseDate = null;
    if (todayDayData && todayDayData.date) {
        baseDate = new Date(todayDayData.date + 'T00:00:00');
    }

    for (let offset = -3; offset <= 3; offset++) {
        const isToday = offset === 0;
        // Future slots (offset > 0) are never real — those days don't exist yet.
        const srcIdx = offset <= 0 ? todayDotIdx + offset : -1;
        const planDay = (srcIdx >= 0 && srcIdx < allDaysForDots.length) ? allDaysForDots[srcIdx].dayData : null;
        const hasData = !!planDay;

        let projectedDate = null;
        if (baseDate) {
            projectedDate = new Date(baseDate);
            projectedDate.setDate(projectedDate.getDate() + offset);
        }

        let dotClass = 'streak-day-dot';
        let dateSub = '';
        let shortLabel = '';
        let studiedLabel = '0m';
        let goalMet = false;

        if (hasData) {
            const dateStr = planDay.date || '';
            if (dateStr) {
                shortLabel = getShortDayLabel(dateStr);
                const dObj = new Date(dateStr + 'T00:00:00');
                dateSub = `(${dObj.getDate()} ${months[dObj.getMonth()]})`;
            } else if (projectedDate) {
                shortLabel = weekdayNames[projectedDate.getDay()];
                dateSub = `(${projectedDate.getDate()} ${months[projectedDate.getMonth()]})`;
            }

            let timerSecs = _tlv2(planDay.dayTimer).total;
            (planDay.rows || []).forEach(row => { timerSecs += _tlv2(row.timer).total; });
            const timerMin = Math.floor(timerSecs / 60);
            goalMet = goalSeconds > 0 && timerSecs >= goalSeconds;
            studiedLabel = timerMin > 0 ? formatMinutes(timerMin) : '0m';

            if (isToday) {
                dotClass += ' dot-today';
                if (goalMet) dotClass += ' dot-complete';
            } else {
                dotClass += timerSecs > 0
                    ? (goalMet ? ' dot-complete' : ' dot-missed')
                    : ' dot-no-data';
            }
        } else {
            // No real plan-day for this slot — either a future day that
            // hasn't been created yet, or (for a brand-new user) there
            // simply isn't enough history to fill a past slot.
            dotClass += ' dot-no-data';
            if (projectedDate) {
                shortLabel = weekdayNames[projectedDate.getDay()];
                dateSub = `(${projectedDate.getDate()} ${months[projectedDate.getMonth()]})`;
            } else {
                shortLabel = offset > 0 ? `+${offset}` : '—';
            }
            studiedLabel = offset > 0 ? 'Not created yet' : 'No data';
        }

        const wrapper = document.createElement('div');
        wrapper.className = 'streak-day-dot-wrapper';
        if (!hasData) {
            wrapper.style.opacity = '0.5'; // Make empty/future days look gray/inactive
        }

        const dot = document.createElement('div');
        dot.className = dotClass;
        if (hasData && goalMet) {
            dot.innerHTML = '<i class="fas fa-check"></i>';
        } else if (hasData && !goalMet) {
            if (dotClass.includes('dot-missed')) {
                dot.innerHTML = '<i class="fas fa-times"></i>';
            } else {
                dot.textContent = shortLabel ? shortLabel[0].toUpperCase() : '';
            }
        } else if (!hasData) {
            dot.textContent = shortLabel ? shortLabel[0].toUpperCase() : (offset > 0 ? `+${offset}` : '');
        }

        dot.title = isToday
            ? `Today — ${studiedLabel} studied`
            : (hasData ? `${planDay.date || shortLabel} — ${studiedLabel} studied` : `${dateSub || shortLabel} — ${studiedLabel}`);

        const label = document.createElement('span');
        label.className = 'streak-dot-label' + (isToday ? ' label-today' : '');
        label.textContent = isToday ? 'Today' : (shortLabel || (offset > 0 ? `+${offset}` : '—'));

        const dateLbl = document.createElement('span');
        dateLbl.className = 'streak-dot-date';
        dateLbl.textContent = dateSub;

        wrapper.appendChild(dot);
        wrapper.appendChild(label);
        wrapper.appendChild(dateLbl);
        dotsContainer.appendChild(wrapper);
    }
}

// ---------------------------------------------------------------
// SAVE GOAL (called by the Save button)
// ---------------------------------------------------------------
function saveGoal() {
    const input = document.getElementById('goal-hours-input');
    if (!input) return;
    const val = parseFloat(input.value);
    if (isNaN(val) || val <= 0 || val > 24) {
        input.style.color = '#ef4444';
        setTimeout(() => input.style.color = '', 800);
        return;
    }
    saveGoalToStorage(val);

    // Persist to Firestore so it survives logout/device switch
    const _db = window._db, _auth = window._auth, _appId = window._appId;
    const _docFn = window._doc, _setDocFn = window._setDoc;
    if (_auth && _auth.currentUser && _db && _appId && _docFn && _setDocFn) {
        const settingsRef = _docFn(_db, `artifacts/${_appId}/users/${_auth.currentUser.uid}/settings`, 'preferences');
        _setDocFn(settingsRef, { dailyGoalHours: val }, { merge: true })
            .catch(e => console.error('Goal save to Firestore failed:', e));
    }

    // Show "Saved!" message briefly
    const msg = document.getElementById('goal-saved-msg');
    if (msg) {
        msg.classList.add('visible');
        setTimeout(() => msg.classList.remove('visible'), 2000);
    }

    // Re-run logic with new goal
    checkAndUpdateStreak();
}
// Exposed on window because the Save button uses an inline onclick="saveGoal()"
// handler in the HTML, and this script runs as an ES module (module-scope
// functions aren't reachable from inline handlers unless exported to window),
// matching the pattern already used for closeModal/toggleSummaryRow elsewhere
// in this file.
window.saveGoal = saveGoal;

// ---------------------------------------------------------------
// INIT — call this on page load
// ---------------------------------------------------------------
function initStreakGoalWidget() {
    // Reset the universal (all months/years) cache so a new account/session
    // doesn't briefly show a previous user's data, then kick off a full
    // cross-month fetch in the background.
    window._allPlanDaysCache = null;
    if (typeof refreshAllPlanDaysCache === 'function') refreshAllPlanDaysCache();

    // Show skeleton while waiting for Firestore data
    const skelDots = document.getElementById('streak-skeleton-dots');
    if (skelDots) skelDots.style.display = 'flex';
    const skelBar = document.getElementById('goal-progress-skeleton');
    if (skelBar) skelBar.style.display = 'block';

    // Reset dot row so stale dots from previous account don't show
    const dotsRow = document.getElementById('streak-days-row');
    if (dotsRow) {
        Array.from(dotsRow.children).forEach(child => {
            if (child.id !== 'streak-skeleton-dots') child.remove();
        });
    }
    // Reset streak numbers to 0 while loading
    const numEl = document.getElementById('streak-number');
    if (numEl) numEl.textContent = '0';
    const bestEl = document.getElementById('streak-best-badge');
    if (bestEl) bestEl.textContent = 'Best: 0';
    const barEl = document.getElementById('goal-progress-bar');
    if (barEl) barEl.style.width = '0%';

    // Restore saved goal into input
    const savedGoal = loadGoal();
    const input = document.getElementById('goal-hours-input');
    if (input) input.value = savedGoal;

    // Poll until _weeksCache is populated (Firestore may be slow on first load).
    // Once data arrives, render the widget. Max wait: 15s.
    let attempts = 0;
    const MAX_ATTEMPTS = 30; // 30 × 500ms = 15s
    function tryRender() {
        const cache = window._weeksCache;
        const hasData = cache && typeof cache === 'object' && Object.keys(cache).length > 0 &&
            Object.values(cache).some(w => w?.days && w.days.length > 0);
        if (hasData || attempts >= MAX_ATTEMPTS) {
            checkAndUpdateStreak();
        } else {
            attempts++;
            setTimeout(tryRender, 500);
        }
    }
    tryRender();
}
/* ============== END: STREAK TRACKER & DAILY GOAL WIDGET ============== */

document.addEventListener('DOMContentLoaded', () => {
    const modals = document.querySelectorAll('.modal');
    if (modals.length > 0) {
        modals.forEach(modal => {
            scrollLockObserver.observe(modal, { 
                attributes: true, 
                attributeFilter: ['style', 'class'] 
            });
        });
    }

    // Note: initStreakGoalWidget() is called from updateAuthUI() after login,
    // not here — it requires auth context (userId, Firestore cache).
});

// Fallback: If DOM is already loaded (e.g. hot reload), attach immediately
if (document.readyState === 'complete' || document.readyState === 'interactive') {
    document.querySelectorAll('.modal').forEach(modal => {
        scrollLockObserver.observe(modal, { 
            attributes: true, 
            attributeFilter: ['style', 'class'] 
        });
    });
}

// Helper to format MCQs for clipboard (FINAL FIX)
function formatMcqsForClipboard(mcqs) {
    return formatMcqsForClipboardPlain(mcqs);
}

// Handler for Copy Buttons
async function handleMcqCopy(data) {
    if (!data || !data.mcqs || data.mcqs.length === 0) {
        showCustomAlert("No MCQs available to copy.", "error");
        return;
    }

    const textToCopy = formatMcqsForClipboard(data.mcqs);

    try {
        await navigator.clipboard.writeText(textToCopy);
        showCustomAlert(`${data.mcqs.length} MCQs copied to clipboard!`, "success");
    } catch (err) {
        console.error('Failed to copy: ', err);
        showCustomAlert("Failed to copy to clipboard.", "error");
    }
}

// Listener for "View Mode" Copy Button
document.getElementById('copy-view-mcq-btn')?.addEventListener('click', () => {
    handleMcqCopy(currentViewMcqData);
});

// Listener for "Study Mode" Copy Button
document.getElementById('copy-study-mcq-btn')?.addEventListener('click', () => {
    handleMcqCopy(currentStudyViewData);
});

// --- PREVENT ACCIDENTAL DATA LOSS ---
// This checks the Sync Status text before allowing a refresh.
window.addEventListener('beforeunload', function (e) {
    const statusText = document.getElementById('sync-status-text');
    
    // If the status is "Syncing..." (yellow) or "Unsaved changes" (yellow), warn the user.
    if (statusText && (statusText.textContent.includes('Syncing') || statusText.textContent.includes('Unsaved'))) {
        // Standard browser command to trigger the "Are you sure?" dialog
        e.preventDefault(); 
        e.returnValue = ''; 
    }
});

// --- SCROLL TOGGLE BUTTON LOGIC (Down arrow until middle of page, Up arrow after middle) ---
const scrollBtn = document.getElementById('scroll-toggle-btn');
if (scrollBtn) {
    const scrollIcon = scrollBtn.querySelector('i');

    const getScrollMidpoint = () => {
        const docHeight = Math.max(
            document.body.scrollHeight,
            document.documentElement.scrollHeight,
            document.body.offsetHeight,
            document.documentElement.offsetHeight
        );
        const maxScroll = Math.max(0, docHeight - window.innerHeight);
        return maxScroll / 2;
    };

    // 1. Monitor Scroll to change Icon (rAF throttled + passive + state-diffed)
    let scrollBtnRaf = null;
    let lastIsBeforeMid = null;
    const syncScrollBtnState = () => {
        scrollBtnRaf = null;
        const midPoint = getScrollMidpoint();
        const isBeforeMid = !(midPoint > 0 && window.scrollY > midPoint);
        if (isBeforeMid === lastIsBeforeMid) return;
        lastIsBeforeMid = isBeforeMid;
        if (isBeforeMid) {
            scrollIcon.classList.remove('fa-arrow-up');
            scrollIcon.classList.add('fa-arrow-down');
            scrollBtn.title = "Scroll to Bottom";
        } else {
            scrollIcon.classList.remove('fa-arrow-down');
            scrollIcon.classList.add('fa-arrow-up');
            scrollBtn.title = "Scroll to Top";
        }
    };

    window.addEventListener('scroll', () => {
        if (scrollBtnRaf) return;
        scrollBtnRaf = requestAnimationFrame(syncScrollBtnState);
    }, { passive: true });
    window.addEventListener('resize', () => {
        if (scrollBtnRaf) return;
        scrollBtnRaf = requestAnimationFrame(syncScrollBtnState);
    }, { passive: true });
    syncScrollBtnState();

    // 2. Click Action
    scrollBtn.addEventListener('click', () => {
        const midPoint = getScrollMidpoint();
        if (window.scrollY <= midPoint) {
            // Before or at middle -> Scroll to Bottom
            const docHeight = Math.max(document.body.scrollHeight, document.documentElement.scrollHeight);
            window.scrollTo({ top: docHeight, behavior: 'smooth' });
        } else {
            // Past middle -> Scroll to Top
            window.scrollTo({ top: 0, behavior: 'smooth' });
        }
    });
}

/// --- NEW FUNCTION: Save Wrong Answers to Review Collection ---
async function saveWrongQuestionsToReview(resultData) {
    if (!resultData.wrongCount && !resultData.notAnsweredCount) return;

    const reviewCollectionRef = collection(db, `artifacts/${appId}/users/${userId}/reviewQuestions`);
    const batch = writeBatch(db);
    let batchCount = 0;

    // Filter for Wrong (false) or Skipped (null/undefined)
    const wrongQuestions = resultData.questions.filter(q => q.isCorrect !== true);

    for (const q of wrongQuestions) {
        const normalized = normalizeMcqItem(q);
        const plainStem = htmlToPlainText(normalized.question || q.question || '') || String(q.question || '');
        // Create a unique ID based on the plain question text to prevent duplicates
        // Replace '/' with '_' and '+' with '-' to make it safe for Firebase paths
        const docId = btoa(unescape(encodeURIComponent(plainStem)))
            .replace(/\//g, '_')
            .replace(/\+/g, '-')
            .substring(0, 150); 
            
        const docRef = doc(reviewCollectionRef, docId);

        const [storageCopy] = toStorageMcqList([normalized]);
        const reviewData = {
            ...storageCopy,
            subject: resultData.subjectName || 'General',
            title: resultData.topicDetail || 'Quiz',
            savedAt: Timestamp.now(),
            lastWrongAt: Timestamp.now() // Update timestamp to show it's recent
        };

        batch.set(docRef, reviewData, { merge: true }); // Merge updates timestamp if exists
        batchCount++;
    }

    if (batchCount > 0) {
        await batch.commit();
        console.log(`Saved ${batchCount} wrong questions to Review Yourself.`);
    }
}

// --- NEW FUNCTION: Load "Wrong Answered" Tests with Subject Tabs ---
async function loadReviewWrongAnswers() {
    if (!currentUser || !userId) return;

    const container = document.getElementById('review-wrong-ans-content');
    container.innerHTML = '<p class="text-center text-gray-500 italic py-10"><i class="fas fa-spinner fa-spin mr-2"></i>Loading your test history...</p>';

    try {
        // 1. Get Results (Use Cache if available, otherwise fetch)
        let results = savedResultsCache;
        if (!results) {
            console.log("Fetching results for Review tab...");
            const resultsCollectionPath = getUserResultsCollectionPath();
            const q = query(collection(db, resultsCollectionPath), orderBy("saveTimestamp", "desc"));
            const querySnapshot = await getDocs(q);
            results = [];
            querySnapshot.forEach((doc) => results.push({ id: doc.id, ...doc.data() }));
            savedResultsCache = results; // Update cache
        }

        // 2. Filter: Only tests with WRONG answers
        const wrongResults = results.filter(r => r.wrongCount > 0);

        if (wrongResults.length === 0) {
            container.innerHTML = `
                <div class="text-center py-10">
                    <div class="bg-emerald-50 rounded-full w-16 h-16 flex items-center justify-center mx-auto mb-3">
                        <i class="fas fa-check text-emerald-500 text-2xl"></i>
                    </div>
                    <p class="text-gray-600 font-medium">Great job! No wrong answers recorded.</p>
                    <p class="text-gray-400 text-sm">Or you haven't taken any tests yet.</p>
                </div>`;
            return;
        }

        // 3. Group by Subject
        const grouped = {};
        wrongResults.forEach(res => {
            const sub = res.subjectName || "General";
            if (!grouped[sub]) grouped[sub] = [];
            grouped[sub].push(res);
        });

        const subjects = Object.keys(grouped).sort();

        // 4. Build UI Structure (Tabs + Content Area)
        let html = `
            <div class="flex gap-2 mb-4 overflow-x-auto pb-2 custom-scrollbar border-b border-gray-100" id="wrong-ans-subject-nav">
                ${subjects.map((sub, idx) => `
                    <button class="px-3 py-1.5 text-xs font-semibold rounded-full border transition-colors whitespace-nowrap
                        ${idx === 0 ? 'bg-indigo-100 text-indigo-700 border-indigo-200' : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'}"
                        data-subject="${escapeHtml(sub)}">
                        ${escapeHtml(sub)} <span class="ml-1 opacity-75 text-[10px] bg-white/50 px-1 rounded">${grouped[sub].length}</span>
                    </button>
                `).join('')}
            </div>

            <div id="wrong-ans-list-container" class="space-y-3">
                </div>
        `;

        container.innerHTML = html;

        // 5. Helper to Render List
        const renderList = (subject) => {
            const listContainer = document.getElementById('wrong-ans-list-container');
            const tests = grouped[subject];
            
            if (!tests) return;

            const listHtml = tests.map(res => {
                const date = res.saveTimestamp?.toDate ? res.saveTimestamp.toDate().toLocaleDateString() : 'N/A';
                return `
                <div class="bg-white border border-gray-200 rounded-lg p-4 shadow-sm hover:shadow-md transition-shadow flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                    <div class="flex-grow min-w-0">
                        <h4 class="font-bold text-gray-800 text-sm truncate" title="${escapeHtml(res.topicName)}">
                            ${escapeHtml(res.topicDetail || res.topicName)}
                        </h4>
                        <div class="text-xs text-gray-500 mt-1 flex items-center gap-3">
                            <span><i class="far fa-calendar-alt mr-1"></i>${date}</span>
                            <span><i class="fas fa-list-ol mr-1"></i>${res.totalQuestions} Qs</span>
                        </div>
                    </div>
                    
                    <div class="flex items-center gap-4 w-full sm:w-auto justify-between sm:justify-end border-t sm:border-t-0 border-gray-100 pt-3 sm:pt-0">
                        <div class="text-right">
                            <div class="text-red-600 font-bold text-sm whitespace-nowrap">
                                ${res.wrongCount} Wrong
                            </div>
                            <div class="text-[10px] text-gray-400">Score: ${res.percentage}%</div>
                        </div>
                        
                        <button class="action-button text-xs view-wrong-qs-btn" 
                                data-result-id="${res.id}" 
                                style="background-color: #4f46e5; padding: 6px 12px;">
                            View
                        </button>
                    </div>
                </div>`;
            }).join('');
            
            listContainer.innerHTML = listHtml;
        };

        // Render first subject by default
        renderList(subjects[0]);

        // 6. Attach Tab Listeners
        const navContainer = document.getElementById('wrong-ans-subject-nav');
        navContainer.addEventListener('click', (e) => {
            const btn = e.target.closest('button');
            if (!btn) return;

            // Update Active State
            navContainer.querySelectorAll('button').forEach(b => {
                b.className = `px-3 py-1.5 text-xs font-semibold rounded-full border transition-colors whitespace-nowrap bg-white text-gray-600 border-gray-200 hover:bg-gray-50`;
            });
            btn.className = `px-3 py-1.5 text-xs font-semibold rounded-full border transition-colors whitespace-nowrap bg-indigo-100 text-indigo-700 border-indigo-200`;

            // Render Content
            renderList(btn.dataset.subject);
        });

        // 7. Attach "View" Button Listeners (Event Delegation)
        document.getElementById('wrong-ans-list-container').addEventListener('click', (e) => {
            const btn = e.target.closest('.view-wrong-qs-btn');
            if(btn) {
                const resultId = btn.dataset.resultId;
                const resultData = results.find(r => r.id === resultId);
                
                if(resultData) {
                    // Filter: Only Wrong Answers
                    const wrongOnly = resultData.questions.filter(q => q.isCorrect === false);
                    
                    // Open Modal using helper
                    renderViewMcqUI(
                        wrongOnly, 
                        "Review Mistakes", 
                        `${resultData.topicDetail} (${resultData.wrongCount} Errors)`, 
                        resultData.subjectName
                    );
                }
            }
        });

    } catch (error) {
        console.error("Error loading review data:", error);
        container.innerHTML = '<p class="text-center text-red-500 py-10">Error loading review data.</p>';
    }
}

// --- PRINT ANSWER SCRIPT FEATURE (FIXED) ---

// --- PRINT ANSWER SCRIPT FEATURE ---

// 1. Live Quiz Print Button
document.getElementById('quiz-print-btn')?.addEventListener('click', function() {
    printAnswerScript();
});

// 2. Saved Result Print Button
document.getElementById('saved-quiz-print-btn')?.addEventListener('click', function() {
    if (currentViewingSavedResult) {
        printAnswerScript(currentViewingSavedResult);
    }
});

function printAnswerScript(savedData = null) {
    // 1. Get Data (Either from passed history or live global state)
    const questions = savedData ? savedData.questions : currentQuizQuestions;

    if (!questions || questions.length === 0) {
        showCustomAlert("No questions to print!", "error");
        return;
    }

    // 2. Calculate Stats
    let correctCount = 0;
    let wrongCount = 0;
    let skippedCount = 0; 

    if (savedData) {
        correctCount = savedData.correctCount;
        wrongCount = savedData.wrongCount;
        skippedCount = savedData.notAnsweredCount;
    } else {
        questions.forEach(q => {
            if (q.isCorrect === true) correctCount++;
            else if (q.isCorrect === false) wrongCount++;
            else skippedCount++;
        });
    }

    // Calculate Score
    const negMark = (typeof quizSettings !== 'undefined') ? quizSettings.negativeMark : 0.25;
    const obtainedMark = savedData ? savedData.finalScore : ((correctCount * 1) - (wrongCount * negMark));
    const totalMark = questions.length;
    const percentage = savedData ? savedData.percentage : ((totalMark > 0) ? ((Math.max(0, obtainedMark) / totalMark) * 100).toFixed(2) : "0.00");
    
    // Get TOTAL Duration
    let totalDuration = "N/A";
    if (savedData && savedData.timeTakenInSeconds) {
        totalDuration = formatTime(savedData.timeTakenInSeconds);
    } else {
        const totalTimeEl = document.getElementById('display-total-time');
        if (totalTimeEl) totalDuration = totalTimeEl.textContent.trim();
    }

    // Get Header Info
    let topicName = "Topic";
    if (savedData) {
        topicName = savedData.topicName || savedData.topicDetail || "Saved Quiz";
    } else {
        const topicEl = document.getElementById('quiz-topic-name');
        if (topicEl) topicName = topicEl.textContent;
    }
    const titleText = `Exam on ${topicName}`;

    // Get Date
    let dateStr;
    if (savedData && savedData.saveTimestamp && savedData.saveTimestamp.toDate) {
        dateStr = savedData.saveTimestamp.toDate().toLocaleDateString('en-GB', {
            day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
        });
    } else {
        dateStr = new Date().toLocaleDateString('en-GB', {
            day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
        });
    }
    const currentYear = new Date().getFullYear();

    // 3. Build HTML
    let printContent = `
    <html>
    <head>
        <title>${escapeHtml(titleText)}</title>
        ${getPrintRichHeadHtml()}
        <style>
            body { font-family: 'Inter', 'Kalpurush', sans-serif; padding: 40px; color: #1f2937; line-height: 1.4; font-size: 12px; }
            
            /* Header Layout */
            .header { 
                border-bottom: 2px solid #374151; padding-bottom: 15px; margin-bottom: 20px; 
                display: flex; justify-content: space-between; align-items: flex-start;
            }
            .header-info { display: flex; flex-direction: column; gap: 2px; }
            .header-info h1 { margin: 0; line-height: 1; font-size: 20px; color: #4f46e5; }
            .header-info p { margin: 0; line-height: 1.2; font-size: 12px; color: #4b5563; font-weight: 600;}
            
            /* Result Summary Box */
            .result-box { 
                width: 280px;
                background: #f9fafb; 
                border: 1px solid #e5e7eb; 
                border-radius: 6px; 
                padding: 10px;
            }
            .result-row-large { display: flex; justify-content: space-between; margin-bottom: 8px; border-bottom: 1px solid #e5e7eb; padding-bottom: 5px; }
            .result-row { display: flex; justify-content: space-between; margin-bottom: 3px; font-size: 11px; }
            
            .lbl { color: #6b7280; font-weight: 600; }
            .val { color: #111827; font-weight: bold; }
            
            .score-big { font-size: 18px; color: #059669; font-weight: 800; }
            .score-big-red { font-size: 18px; color: #4f46e5; font-weight: 800; }

            /* Two Column Layout */
            .questions-wrapper { column-count: 2; column-gap: 30px; }

            /* Questions */
            .q-item { 
                margin-bottom: 12px; break-inside: avoid; page-break-inside: avoid;
                border-bottom: 1px dashed #e5e7eb; padding-bottom: 8px; 
            }
            .q-text { font-weight: bold; font-size: 13px; margin-bottom: 8px; }
            
            /* Options Styling */
            .opt { 
                padding: 3px 6px; margin-bottom: 2px; border-radius: 4px; font-size: 12px; 
                border: 1px solid transparent; display: flex; justify-content: space-between; align-items: flex-start;
            }
            
            .opt-label {
                display: inline-block; width: 18px; height: 18px; line-height: 16px; 
                text-align: center; border: 1px solid #6b7280; border-radius: 50%;
                margin-right: 8px; font-size: 10px; font-weight: 700; flex-shrink: 0;
                color: #374151; text-transform: lowercase; 
            }

            .opt-content { display: flex; align-items: flex-start; }
            .opt.correct { background-color: #d1fae5; border-color: #10b981; color: #064e3b; font-weight: 600; }
            .opt.correct .opt-label { border-color: #059669; color: #064e3b; background: white; }
            .opt.wrong-choice { background-color: #fee2e2; border-color: #ef4444; color: #991b1b; }
            .opt.wrong-choice .opt-content > span:last-child { text-decoration: line-through; } 
            .opt.wrong-choice .opt-label { border-color: #b91c1c; color: #b91c1c; background: white; }
            .opt.user-correct { border: 1px solid #059669; background-color: #d1fae5; }
            
            .badge { font-size: 9px; font-weight: bold; padding: 1px 4px; border-radius: 3px; color: white; margin-left: 5px; white-space: nowrap; margin-top: 1px; text-decoration: none !important;}
            .bg-green { background-color: #10b981; }
            .bg-red { background-color: #ef4444; }
            .note { margin-top: 5px; padding: 5px; background-color: #eff6ff; border-left: 2px solid #3b82f6; font-size: 11px; color: #1e3a8a; }

            /* Footer Section */
            .print-footer {
                margin-top: 30px; border-top: 1px solid #374151; padding-top: 15px;
                display: flex; justify-content: space-between; align-items: center; page-break-inside: avoid;
            }
            .footer-info p { margin: 2px 0; font-size: 11px; color: #1f2937; font-weight: 600; }
            .footer-info .copyright { font-size: 10px; color: #6b7280; margin-top: 5px; font-weight: 400; }
            .footer-qr img { width: 60px; height: 60px; border: 1px solid #e5e7eb; padding: 2px; border-radius: 4px; }
        </style>
    </head>
    <body>
        <div class="header">
            <div class="header-info">
                <h1>${escapeHtml(titleText)}</h1>
                <p>Date: ${escapeHtml(dateStr)}</p>
                <p style="margin-bottom: 2px;">Candidate ID: ${escapeHtml(currentUser ? (currentUser.email || currentUser.uid.substring(0,8)) : 'Guest')}</p>
                <img src="https://classcaddy.netlify.app/images/qr2.png" alt="Scan to Visit" style="display: block; width: 50px; height: 50px; margin: 0; border: 1px solid #e5e7eb; padding: 2px; border-radius: 4px;">
            </div>
            
            <div class="result-box">
                <div class="result-row-large">
                    <div>
                        <div class="lbl">Obtained Mark</div>
                        <div class="score-big">${Number(obtainedMark).toFixed(2)}</div>
                    </div>
                    <div style="text-align:right;">
                        <div class="lbl">Full Mark</div>
                        <div class="score-big-red">${totalMark}</div>
                    </div>
                </div>
                <div class="result-row">
                    <span class="lbl">Percentage:</span> <span class="val">${percentage}%</span>
                </div>
                <div class="result-row">
                    <span class="lbl">Total Questions:</span> <span class="val">${totalMark}</span>
                </div>
                 <div class="result-row">
                    <span class="lbl">Correct:</span> <span class="val" style="color:#059669;">${correctCount}</span>
                </div>
                 <div class="result-row">
                    <span class="lbl">Wrong:</span> <span class="val" style="color:#dc2626;">${wrongCount}</span>
                </div>
                <div class="result-row">
                    <span class="lbl">Skipped:</span> <span class="val">${skippedCount}</span> 
                </div>
                <div class="result-row">
                    <span class="lbl">Duration:</span> <span class="val">${totalDuration}</span>
                </div>
            </div>
        </div>
        <div class="questions-wrapper">
    `;

    // 4. Loop Questions
    questions.forEach((q, index) => {
        printContent += `<div class="q-item"><div class="q-text">Q${index + 1}. ${renderMcqFieldHtml(q, 'question')}</div>`;
        
        (q.options || []).forEach((opt, i) => {
            let className = 'opt';
            let badge = '';
            const label = String.fromCharCode(97 + i); 

            const isCorrectAnswer = isOptionCorrect(q, i, opt);
            const isUserSelected = (typeof q.userAnswerIndex === 'number' && q.userAnswerIndex >= 0)
                ? (i === q.userAnswerIndex)
                : (q.userAnswer !== null && q.userAnswer !== undefined && opt === q.userAnswer);

            if (isCorrectAnswer) className += ' correct';
            
            if (isUserSelected) {
                if (isCorrectAnswer) {
                    className += ' user-correct'; 
                    badge = `<span class="badge bg-green">Your Answer</span>`;
                } else {
                    className += ' wrong-choice';
                    badge = `<span class="badge bg-red">Your Answer</span>`;
                }
            }

            printContent += `
            <div class="${className}">
                <div class="opt-content"><span class="opt-label">${label}</span><span>${renderMcqFieldHtml(q, 'option', i)}</span></div>
                ${badge}
            </div>`;
        });

        if (q.noteHtml || q.note || q.explanationHtml || q.explanation) {
            const fieldName = (q.noteHtml || q.note) ? 'note' : 'explanation';
            printContent += `<div class="note"><strong>Note:</strong> ${renderMcqFieldHtml(q, fieldName)}</div>`;
        }
        printContent += `</div>`;
    });

    printContent += `</div>`; // End questions-wrapper

    // 5. Add Footer
    printContent += `
        <div class="print-footer">
            <div class="footer-info">
                <p>Instructor: Emam Mehedi</p>
                <p>Facebook: fb.com/emammehedi17</p>
                <p>Phone: 01743303877</p> 
                <p class="copyright">&copy; ${currentYear} Class Caddy. All rights reserved.</p>
            </div>
            <div class="footer-qr">
                <img src="https://classcaddy.netlify.app/images/qr2.png" alt="Scan to Visit">
            </div>
        </div>
        <script>
            window.onload = function() { window.print(); }
        </script>
    </body></html>`;

    // 6. Open New Tab
    const win = window.open('', '_blank');
    if (win) {
        win.document.write(printContent);
        win.document.close();
    } else {
        showCustomAlert("Please allow popups to print!", "error");
    }
}

// --- SKELETON LOADER HELPERS ---
function getStudyPlanSkeleton() {
    return `
        <div class="mb-12 p-6 card border border-gray-100">
            <div class="flex justify-between items-start mb-6">
                <div class="skeleton h-8 w-64 rounded"></div>
                <div class="flex gap-2"><div class="skeleton h-8 w-32 rounded"></div></div>
            </div>
            <div class="flex gap-6 mb-10 overflow-hidden">
                <div class="skeleton h-32 w-32 rounded-full flex-shrink-0"></div>
                <div class="skeleton h-32 w-32 rounded-full flex-shrink-0"></div>
                <div class="skeleton h-32 w-32 rounded-full flex-shrink-0"></div>
            </div>
            <div class="space-y-6">
                <div class="skeleton h-6 w-48 rounded mb-2"></div>
                <div class="skeleton h-32 w-full rounded-lg"></div>
                <div class="skeleton h-6 w-48 rounded mb-2 mt-6"></div>
                <div class="skeleton h-32 w-full rounded-lg"></div>
            </div>
        </div>
    `;
}

function getListSkeleton() {
    return `
        <div class="space-y-4 p-2">
            <div class="skeleton h-14 w-full rounded-lg"></div>
            <div class="skeleton h-14 w-full rounded-lg"></div>
            <div class="skeleton h-14 w-full rounded-lg"></div>
            <div class="skeleton h-14 w-full rounded-lg"></div>
            <div class="skeleton h-14 w-full rounded-lg"></div>
        </div>
    `;
}

function getCardSkeleton() {
    return `
        <div class="study-card mb-4 p-5 border border-gray-200 rounded-lg bg-white shadow-sm">
            <div class="skeleton h-5 w-3/4 rounded mb-5"></div>
            <div class="space-y-3 mb-5">
                <div class="skeleton h-4 w-1/2 rounded"></div>
                <div class="skeleton h-4 w-2/3 rounded"></div>
                <div class="skeleton h-4 w-1/2 rounded"></div>
                <div class="skeleton h-4 w-3/4 rounded"></div>
            </div>
            <div class="skeleton h-10 w-48 rounded"></div>
        </div>
        <div class="study-card mb-4 p-5 border border-gray-200 rounded-lg bg-white shadow-sm">
            <div class="skeleton h-5 w-4/5 rounded mb-5"></div>
            <div class="space-y-3 mb-5">
                <div class="skeleton h-4 w-2/3 rounded"></div>
                <div class="skeleton h-4 w-1/2 rounded"></div>
                <div class="skeleton h-4 w-3/4 rounded"></div>
                <div class="skeleton h-4 w-1/2 rounded"></div>
            </div>
            <div class="skeleton h-10 w-48 rounded"></div>
        </div>
    `;
}

// --- FULLSCREEN TIMER: SPACEBAR START/PAUSE ---
document.addEventListener('keydown', (e) => {
    if (e.key !== ' ') return;
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
    const fsModal = document.getElementById('fullscreen-timer-modal');
    if (fsModal && fsModal.style.display !== 'none' && fsModal.style.display !== '') {
        e.preventDefault();
        document.getElementById('fullscreen-timer-startpause-btn')?.click();
        return;
    }
    const miniModal = document.getElementById('mini-timer-modal');
    if (miniModal && miniModal.style.display !== 'none' && miniModal.style.display !== '') {
        e.preventDefault();
        document.getElementById('mini-timer-startpause-btn')?.click();
    }
});

// --- NEW: KEYBOARD SHORTCUTS FOR QUIZZES ---
document.addEventListener('keydown', (e) => {
    // 1. Only run if the live quiz screen is actually active and visible
    const quizMainScreen = document.getElementById('quiz-main-screen');
    if (!quizMainScreen || quizMainScreen.classList.contains('hidden') || quizMainScreen.style.display === 'none') {
        return;
    }

    // Skip if fullscreen or mini timer is open
    const fsModal = document.getElementById('fullscreen-timer-modal');
    if (fsModal && fsModal.style.display !== 'none' && fsModal.style.display !== '') return;
    const miniModal = document.getElementById('mini-timer-modal');
    if (miniModal && miniModal.style.display !== 'none' && miniModal.style.display !== '') return;

    // 2. Prevent triggering if the user happens to be typing in an input field somewhere
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;

    // 3. Get the current option buttons on the screen
    const options = document.querySelectorAll('#quiz-options-container .quiz-option-btn');
    
    // 4. Map the keys to button clicks
    switch(e.key.toLowerCase()) {
        case '1':
        case 'a':
            if (options[0] && !options[0].disabled) options[0].click();
            break;
        case '2':
        case 'b':
            if (options[1] && !options[1].disabled) options[1].click();
            break;
        case '3':
        case 'c':
            if (options[2] && !options[2].disabled) options[2].click();
            break;
        case '4':
        case 'd':
            if (options[3] && !options[3].disabled) options[3].click();
            break;
        case 'enter':
        case 'arrowright':
            const nextBtn = document.getElementById('quiz-next-btn');
            // Only click next if it's enabled (e.g., they answered or strict mode allows it)
            if (nextBtn && !nextBtn.disabled && !nextBtn.hidden) nextBtn.click();
            break;
        case ' ': // Spacebar
            e.preventDefault(); // Prevent the spacebar from scrolling the page down
            const skipBtn = document.getElementById('quiz-skip-btn');
            if (skipBtn && !skipBtn.hidden && skipBtn.style.display !== 'none') skipBtn.click();
            break;
        case 'arrowleft':
            const prevBtn = document.getElementById('quiz-prev-btn');
            if (prevBtn && !prevBtn.disabled && !prevBtn.classList.contains('hidden') && prevBtn.style.visibility !== 'hidden') {
                prevBtn.click();
            }
            break;
    }
});

// --- BRIDGE FOR NEW BCS MATE-INSPIRED EXAMINATION MODULE ---
// Exposes live context, Study Plan question repository access, and persistence helpers
// cleanly without modifying or interfering with the Classic Test Module.
window.__StudyPlanQuizBridge = {
    getUserId: () => userId,
    isGuestMode: () => Boolean(isGuestMode),
    getDb: () => db,
    preProcessVocab: (vocabData) => preProcessVocab(vocabData || []),
    generateQuizData: (questionList, optionPool) => generateQuizData(questionList || [], optionPool || { allWords: [], allBanglaMeanings: [], allSynonyms: [], allAntonyms: [] }),
    getLaunchContext: () => {
        const subjectName = window.currentQuizSubjectInfo?.subjectName || 'Study Plan';
        const topicDetail = window.currentQuizSubjectInfo?.topicDetail || '';

        if (Array.isArray(currentVocabData) && currentVocabData.length > 0 && currentOptionPool) {
            const generated = generateQuizData(currentVocabData, currentOptionPool);
            return {
                quizKind: 'vocab',
                subjectName,
                topicDetail,
                title: topicDetail ? `${subjectName}: ${topicDetail}` : subjectName,
                monthId: window.currentQuizSourceInfo?.monthId || null,
                weekId: window.currentQuizSourceInfo?.weekId || null,
                dayIndex: window.currentQuizSourceInfo?.dayIndex ?? null,
                rowIndex: window.currentQuizSourceInfo?.rowIndex ?? null,
                questions: generated
            };
        }

        const mcqSource = (Array.isArray(currentSerialQuestions) && currentSerialQuestions.length > 0)
            ? currentSerialQuestions
            : (Array.isArray(currentMcqData) && currentMcqData.length > 0 ? currentMcqData : []);

        if (mcqSource.length > 0) {
            return {
                quizKind: 'mcq',
                quizType: currentMcqTarget?.quizType || null,
                subjectName,
                topicDetail,
                title: topicDetail ? `${subjectName} — ${topicDetail}` : subjectName,
                monthId: currentMcqTarget?.monthId || null,
                weekId: currentMcqTarget?.weekId || null,
                dayIndex: currentMcqTarget?.dayIndex ?? null,
                rowIndex: currentMcqTarget?.rowIndex ?? null,
                questions: mcqSource.map((q, idx) => {
                    const n = normalizeMcqItem(q, idx);
                    return {
                        version: n.version,
                        uid: q.uid || n.uid,
                        sourceMcqUid: q.uid || n.uid || null,
                        sourceMcqIndex: idx,
                        question: n.question,
                        questionHtml: n.questionHtml,
                        options: n.options.slice(),
                        optionsHtml: n.optionsHtml.slice(),
                        correctAnswer: n.correctAnswer,
                        correctAnswerHtml: n.correctAnswerHtml,
                        correctIndex: n.correctIndex,
                        explanation: n.explanation || null,
                        explanationHtml: n.explanationHtml || null,
                        note: n.note || null,
                        noteHtml: n.noteHtml || null,
                        hasMath: n.hasMath,
                        hasCode: n.hasCode,
                        hasMedia: n.hasMedia
                    };
                })
            };
        }

        return null;
    },
    fetchAllStudyPlanData: async () => {
        if (!userId || !db) return [];
        const plansPath = getUserPlansCollectionPath();
        const monthsQuery = query(collection(db, plansPath), orderBy(documentId(), 'asc'));
        const monthsSnap = await getDocs(monthsQuery);
        const weekOrder = ['week1', 'week2', 'week3', 'week4'];

        const monthPromises = monthsSnap.docs.map(async (monthDoc) => {
            const monthId = monthDoc.id;
            const monthData = monthDoc.data() || {};
            const weeksSnap = await getDocs(collection(db, monthDoc.ref.path, 'weeks'));
            const weeks = weeksSnap.docs
                .map(wDoc => ({
                    weekId: wDoc.id,
                    days: Array.isArray(wDoc.data()?.days) ? wDoc.data().days : []
                }))
                .sort((a, b) => weekOrder.indexOf(a.weekId) - weekOrder.indexOf(b.weekId));

            return {
                monthId,
                monthName: monthData.monthName || monthId,
                weeks
            };
        });

        return Promise.all(monthPromises);
    },
    fetchClassicQuizResults: async () => {
        if (!userId || !db || isGuestMode) return [];
        const snap = await getDocs(collection(db, getUserResultsCollectionPath()));
        return snap.docs.map(d => ({ id: d.id, ...d.data() }));
    },
    fetchNewExamResults: async () => {
        if (!userId || !db || isGuestMode) return [];
        const snap = await getDocs(collection(db, `artifacts/${appId}/users/${userId}/examResults`));
        return snap.docs
            .map(d => ({ id: d.id, ...d.data() }))
            .sort((a, b) => (b.timestampMs || 0) - (a.timestampMs || 0));
    },
    saveNewExamResult: async (payload) => {
        if (!userId || !db || isGuestMode) return null;
        const docId = payload.attemptId || ('ex_' + Date.now());
        await setDoc(doc(db, `artifacts/${appId}/users/${userId}/examResults`, docId), {
            ...payload,
            savedAt: Timestamp.now()
        });
        return docId;
    },
    fetchActiveExamDraft: async () => {
        if (!userId || !db || isGuestMode) return null;
        const snap = await getDoc(doc(db, `artifacts/${appId}/users/${userId}/examDrafts`, 'active'));
        const payload = snap.exists() ? snap.data() : null;
        return payload?.draft && Array.isArray(payload.draft.questions) ? payload.draft : null;
    },
    saveActiveExamDraft: async (draft) => {
        if (!userId || !db || isGuestMode || !draft?.attemptId) return false;
        await setDoc(doc(db, `artifacts/${appId}/users/${userId}/examDrafts`, 'active'), {
            draft,
            updatedAt: Timestamp.now()
        });
        return true;
    },
    clearActiveExamDraft: async (attemptId = null) => {
        if (!userId || !db || isGuestMode) return;
        const draftRef = doc(db, `artifacts/${appId}/users/${userId}/examDrafts`, 'active');
        if (attemptId) {
            const snap = await getDoc(draftRef);
            if (snap.exists() && snap.data()?.draft?.attemptId !== attemptId) return;
        }
        await deleteDoc(draftRef);
    },
    subscribeActiveExamDraft: (callback) => {
        if (!userId || !db || isGuestMode || typeof callback !== 'function') return () => {};
        return onSnapshot(doc(db, `artifacts/${appId}/users/${userId}/examDrafts`, 'active'), (snap) => {
            const draft = snap.exists() ? snap.data()?.draft : null;
            callback(draft && Array.isArray(draft.questions) ? draft : null);
        }, (error) => console.warn('[Exam] Active draft sync listener failed:', error));
    },
    deleteNewExamResult: async (docId) => {
        if (!userId || !db || isGuestMode || !docId) return;
        await deleteDoc(doc(db, `artifacts/${appId}/users/${userId}/examResults`, docId));
    },
    fetchReviewQuestions: async () => {
        if (!userId || !db || isGuestMode) return [];
        const snap = await getDocs(collection(db, `artifacts/${appId}/users/${userId}/reviewQuestions`));
        return snap.docs.map(d => ({ id: d.id, ...d.data() }));
    },
    syncWrongQuestionsToReview: async (resultRecord) => {
        if (!userId || !db || isGuestMode || !resultRecord) return;
        await saveWrongQuestionsToReview({
            wrongCount: resultRecord.wrongCount,
            notAnsweredCount: resultRecord.unansweredCount,
            subjectName: resultRecord.subjectSummary || 'Examination',
            topicDetail: resultRecord.title || 'New Exam UI',
            questions: resultRecord.questions || []
        });
    },
    fetchExamBookmarks: async () => {
        if (!userId || !db || isGuestMode) return [];
        const snap = await getDoc(doc(db, `artifacts/${appId}/users/${userId}/settings`, 'examBookmarks'));
        if (!snap.exists()) return [];
        const ids = snap.data()?.ids;
        return Array.isArray(ids) ? ids : [];
    },
    saveExamBookmarks: async (idsArray) => {
        if (!userId || !db || isGuestMode) return;
        await setDoc(doc(db, `artifacts/${appId}/users/${userId}/settings`, 'examBookmarks'), {
            ids: Array.isArray(idsArray) ? idsArray : [],
            updatedAt: Timestamp.now()
        });
    },
    updateStudyPlanMcq: async (payload = {}) => {
        if (!userId || !db || isGuestMode) {
            return { savedRemote: false, reason: 'guest' };
        }
        const plansPath = getUserPlansCollectionPath();
        if (!plansPath) {
            return { savedRemote: false, reason: 'no-plans-path' };
        }

        const {
            monthId,
            weekId,
            dayIndex,
            rowIndex,
            sourceMcqIndex,
            sourceMcqUid,
            originalQuestion,
            originalFingerprint,
            updatedMcq
        } = payload;

        if (!updatedMcq) {
            return { savedRemote: false, reason: 'invalid-payload' };
        }

        const origQNorm = normalizeCompareText(originalQuestion || '');
        const matchesCandidate = (rawItem, idx) => {
            if (!rawItem || typeof rawItem !== 'object') return false;
            if (sourceMcqUid && rawItem.uid && rawItem.uid === sourceMcqUid) return true;
            const normItem = normalizeMcqItem(rawItem, idx);
            if (originalFingerprint && normItem.fingerprint === originalFingerprint) return true;
            if (origQNorm && normalizeCompareText(normItem.questionHtml || normItem.question || '') === origQNorm) return true;
            return false;
        };

        const patchWeekDoc = async (targetMonthId, targetWeekId, hintDayIdx, hintRowIdx) => {
            const weekDocRef = doc(db, plansPath, targetMonthId, 'weeks', targetWeekId);
            const weekSnap = await getDoc(weekDocRef);
            if (!weekSnap.exists()) return null;
            const days = Array.isArray(weekSnap.data()?.days)
                ? weekSnap.data().days.map(d => ({
                    ...d,
                    rows: Array.isArray(d.rows) ? d.rows.map(r => ({ ...r })) : []
                }))
                : [];

            const dayCandidates = (hintDayIdx !== null && hintDayIdx !== undefined && days[Number(hintDayIdx)])
                ? [Number(hintDayIdx)]
                : days.map((_, i) => i);

            for (const dIdx of dayCandidates) {
                const dayObj = days[dIdx];
                if (!dayObj || !Array.isArray(dayObj.rows)) continue;
                const rowCandidates = (hintRowIdx !== null && hintRowIdx !== undefined && dayObj.rows[Number(hintRowIdx)])
                    ? [Number(hintRowIdx)]
                    : dayObj.rows.map((_, i) => i);

                for (const rIdx of rowCandidates) {
                    const rowObj = dayObj.rows[rIdx];
                    if (!rowObj || !Array.isArray(rowObj.mcqData) || rowObj.mcqData.length === 0) continue;

                    const list = rowObj.mcqData.slice();
                    let foundIdx = -1;

                    // 1. Direct index + match verification
                    if (typeof sourceMcqIndex === 'number' && sourceMcqIndex >= 0 && sourceMcqIndex < list.length) {
                        if (matchesCandidate(list[sourceMcqIndex], sourceMcqIndex)) {
                            foundIdx = sourceMcqIndex;
                        }
                    }
                    // 2. Search row items by uid / fingerprint / question text
                    if (foundIdx === -1) {
                        foundIdx = list.findIndex((item, idx) => matchesCandidate(item, idx));
                    }

                    if (foundIdx !== -1) {
                        const existingRaw = list[foundIdx] || {};
                        const mergedCandidate = {
                            ...existingRaw,
                            ...updatedMcq,
                            fingerprint: '',
                            hasMath: false,
                            hasCode: false,
                            hasMedia: false,
                            hasHtmlFormatting: false,
                            id: existingRaw.id !== undefined ? existingRaw.id : (foundIdx + 1),
                            uid: existingRaw.uid || updatedMcq.uid || sourceMcqUid
                        };
                        const storageItem = toStorageMcqList([mergedCandidate])[0];
                        if (existingRaw.id !== undefined) storageItem.id = existingRaw.id;
                        list[foundIdx] = storageItem;
                        dayObj.rows[rIdx] = { ...rowObj, mcqData: list };

                        await updateDoc(weekDocRef, { days });

                        // Sync Study Plan in-memory caches & row DOM if currently rendered
                        if (targetMonthId === currentDisplayedMonthId && activeWeeksDataCache && activeWeeksDataCache[targetWeekId]) {
                            activeWeeksDataCache[targetWeekId].days = days;
                        }
                        try {
                            const rowBtn = document.querySelector(`[data-month-id="${targetMonthId}"] [data-week-id="${targetWeekId}"] [data-day-index="${dIdx}"] tr[data-row-index="${rIdx}"] .add-row-mcq-btn`);
                            if (rowBtn && rowBtn.dataset.tempMcq) {
                                rowBtn.dataset.tempMcq = JSON.stringify(list);
                            }
                            if (Array.isArray(currentMcqData)) {
                                currentMcqData.forEach((item, idx) => {
                                    if (matchesCandidate(item, idx)) currentMcqData[idx] = storageItem;
                                });
                            }
                            if (Array.isArray(currentSerialQuestions)) {
                                currentSerialQuestions.forEach((item, idx) => {
                                    if (matchesCandidate(item, idx)) currentSerialQuestions[idx] = normalizeMcqItem(storageItem, idx);
                                });
                            }
                        } catch (syncErr) {
                            console.warn('[NewExamBridge] Optional local cache sync skipped:', syncErr);
                        }

                        return { savedRemote: true, storageItem, monthId: targetMonthId, weekId: targetWeekId, dayIndex: dIdx, rowIndex: rIdx, mcqIndex: foundIdx };
                    }
                }
            }
            return null;
        };

        try {
            if (monthId && weekId) {
                const directRes = await patchWeekDoc(monthId, weekId, dayIndex, rowIndex);
                if (directRes) return directRes;
            }

            // Fallback search across user's months/weeks (e.g. inherited day/week/study view collections)
            const monthsSnap = await getDocs(collection(db, plansPath));
            for (const mDoc of monthsSnap.docs) {
                if (monthId && mDoc.id !== monthId) continue;
                const weeksSnap = await getDocs(collection(db, mDoc.ref.path, 'weeks'));
                for (const wDoc of weeksSnap.docs) {
                    if (weekId && wDoc.id !== weekId) continue;
                    const res = await patchWeekDoc(mDoc.id, wDoc.id, dayIndex, rowIndex);
                    if (res) return res;
                }
            }

            return { savedRemote: false, reason: 'not-found' };
        } catch (err) {
            console.error('[NewExamBridge] Failed to update MCQ in Firestore:', err);
            return { savedRemote: false, reason: 'error', error: err };
        }
    }
};
