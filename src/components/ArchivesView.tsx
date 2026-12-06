import React, { useState, useEffect, useRef, useMemo } from 'react';
import { ArchiveCardButton, DriveConnectionConfig, ThemeMode, UserProfile } from '../types';
import { db } from '../lib/firebase';
import { doc, getDoc, setDoc, deleteDoc, onSnapshot } from 'firebase/firestore';
import {
  clearDriveTokenInMemory,
  connectDriveAccount,
  copyDriveFile,
  deleteDriveFile,
  ensureDriveAccessToken,
  ensureDriveFolderForPath,
  ensureDriveRootFolder,
  extractDriveIdFromUrl,
  getDriveDownloadUrl,
  getDrivePreviewUrl,
  initDriveAuthListener,
  isDriveTokenActive,
  loadLocalDriveConfig,
  moveDriveItem,
  renameDriveItem,
  replaceDriveFileContent,
  saveDriveConfigToCloud,
  subscribeDriveConfig,
  syncDriveFilePermissions,
  trySilentDriveToken,
  uploadFileToDrive,
} from '../lib/googleDrive';
import { DriveUploadModal } from './DriveUploadModal';
import { DriveSettingsAndAccessModal } from './DriveSettingsAndAccessModal';
import { FirebaseToDriveModal, collectLegacyFirebaseItems } from './FirebaseToDriveModal';
import { MoveCardModal } from './MoveCardModal';
import { SecuredAccessModal } from './SecuredAccessModal';
import { DriveConfirmDialogState, DriveConfirmModal } from './DriveConfirmModal';
import {
  GraduationCap,
  BookOpen,
  Award,
  Briefcase,
  FileText,
  Sparkles,
  Layers,
  Compass,
  Folder,
  FolderTree,
  FolderPlus,
  ExternalLink,
  Lock,
  Unlock,
  Plus,
  Trash2,
  Edit3,
  Check,
  X,
  ArrowUp,
  ArrowDown,
  ArrowLeft,
  Key,
  ShieldCheck,
  RotateCcw,
  Settings,
  Code2,
  Upload,
  Globe,
  FileCode,
  Eye,
  Maximize2,
  ChevronRight,
  Home,
  FolderOpen,
  Cloud,
  CloudCheck,
  CloudUpload,
  Database,
  RefreshCw,
  LayoutGrid,
  Monitor,
  Share2,
  Link,
  Copy,
  Download,
  Image as ImageIcon,
  Loader2,
  FolderInput,
  Users,
  Shield,
  HardDrive,
} from 'lucide-react';
import { Windows11Explorer } from './Windows11Explorer';

interface ArchivesViewProps {
  theme?: ThemeMode;
  isExplorerMode?: boolean;
  onToggleExplorerMode?: () => void;
  user?: UserProfile | null;
}

const STORAGE_KEY = 'class_caddy_archive_buttons';
const DEV_AUTH_KEY = 'class_caddy_dev_auth';
const ADMIN_TOKEN_KEY = 'class_caddy_admin_token';
const FIRESTORE_DOC_PATH = 'global_tree'; // doc in archive_settings collection

// SHA-256 hash of 'Mehedi@#23877' for secure standalone / static host (Netlify / GitHub Pages) verification
const STATIC_ADMIN_HASH = '1f13769cce7fa4fc5b161405b0c9535dbf503df774d6c4295bb2d7a9657076a5';

// Fast Browser-native SHA-256 helper using Web Crypto API
async function sha256Hex(text: string): Promise<string> {
  try {
    const encoder = new TextEncoder();
    const data = encoder.encode(text);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return '';
  }
}

const INITIAL_POEMS_SUBFOLDERS: ArchiveCardButton[] = [
  {
    id: 'poem-aghmid',
    title: 'Aghmid Jufunaka Tubshir (أغمض جفونك تبصر)',
    subtitle: 'Mikhail Naimy • Modern Poetry Analysis & Audio Recitation',
    link: 'poem-aghmid.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'BookOpen',
    colorTheme: 'emerald',
    badgeText: 'Poem 1',
    createdAt: 201,
  },
  {
    id: 'poem-aghniya',
    title: 'Ughniyat al-Layl (أغنية الليل)',
    subtitle: 'Elias Abu Shabaka • Romantic Symbolism & Stanza Breakdown',
    link: 'poem-aghniya.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'BookOpen',
    colorTheme: 'emerald',
    badgeText: 'Poem 2',
    createdAt: 202,
  },
  {
    id: 'poem-akhi',
    title: 'Akhi (أخي)',
    subtitle: 'Mikhail Naimy • Humanistic Post-War Reflections & Metrics',
    link: 'poem-akhi.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'BookOpen',
    colorTheme: 'emerald',
    badgeText: 'Poem 3',
    createdAt: 203,
  },
  {
    id: 'poem-anqa',
    title: "Ta'ir al-Anqa (طائر العنقاء)",
    subtitle: 'Badr Shakir al-Sayyab • Free Verse Mythological Realism',
    link: 'poem-anqa.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'BookOpen',
    colorTheme: 'blue',
    badgeText: 'Poem 4',
    createdAt: 204,
  },
  {
    id: 'poem-eid',
    title: 'Eid al-Shuhada (عيد الشهداء)',
    subtitle: 'Elia Abu Madi • Mahjar Patriotic Elegiac Ode',
    link: 'poem-eid.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'BookOpen',
    colorTheme: 'amber',
    badgeText: 'Poem 5',
    createdAt: 205,
  },
  {
    id: 'poem-ina',
    title: 'Ana (أنا)',
    subtitle: 'Nazik al-Malaika • Pioneering Arabic Free Verse Revolution',
    link: 'poem-ina.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'BookOpen',
    colorTheme: 'purple',
    badgeText: 'Poem 6',
    createdAt: 206,
  },
  {
    id: 'poem-nahr',
    title: 'Al-Nahr al-Mutajammid (النهر المتجمد)',
    subtitle: 'Mikhail Naimy • Meditative Nature & Spiritual Allegory',
    link: 'poem-nahr.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'BookOpen',
    colorTheme: 'indigo',
    badgeText: 'Poem 7',
    createdAt: 207,
  },
  {
    id: 'poem-nihaya',
    title: 'Nihayat al-Mataf (نهاية المطاف)',
    subtitle: 'Abd al-Rahman Shukri • Diwan School Philosophical Introspection',
    link: 'poem-nihaya.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'BookOpen',
    colorTheme: 'rose',
    badgeText: 'Poem 8',
    createdAt: 208,
  },
  {
    id: 'poem-usfur',
    title: "Usfur al-Jannah (عصفور الجنة)",
    subtitle: 'Abd al-Rahman Shukri • Lyric Romanticism & Nature Dialogue',
    link: 'poem-usfur.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'BookOpen',
    colorTheme: 'emerald',
    badgeText: 'Poem 9',
    createdAt: 209,
  },
  {
    id: 'poem-summaries',
    title: 'All Poem Summaries (ملخص القصائد)',
    subtitle: 'Comprehensive 8th Semester Modern Poetry Master Summary Sheet',
    link: 'poem-summaries.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'FileText',
    colorTheme: 'emerald',
    badgeText: 'Master Sheet',
    createdAt: 210,
  },
];

const INITIAL_BIOGRAPHIES_SUBFOLDERS: ArchiveCardButton[] = [
  {
    id: 'bio-abu-madi',
    title: 'Elia Abu Madi (إيليا أبو ماضي)',
    subtitle: 'Life, Mahjar Literary League & Major Works',
    link: 'biography-abu-madi.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'GraduationCap',
    colorTheme: 'amber',
    badgeText: 'Biography',
    createdAt: 211,
  },
  {
    id: 'bio-abu-shabaka',
    title: 'Elias Abu Shabaka (إلياس أبو شبكة)',
    subtitle: 'Romantic Pioneer, Life and Critical Legacy',
    link: 'biography-abu-shabaka.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'GraduationCap',
    colorTheme: 'rose',
    badgeText: 'Biography',
    createdAt: 212,
  },
  {
    id: 'bio-badr-shakir',
    title: 'Badr Shakir al-Sayyab (بدر شاكر السياب)',
    subtitle: 'Free Verse Icon, Rain Song & Modern Poetics',
    link: 'biography-badr-shakir.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'GraduationCap',
    colorTheme: 'blue',
    badgeText: 'Biography',
    createdAt: 213,
  },
  {
    id: 'bio-mikhail',
    title: 'Mikhail Naimy (ميخائيل نعيمة)',
    subtitle: 'The Book of Mirdad Author, Pen League Philosopher',
    link: 'biography-mikhail.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'GraduationCap',
    colorTheme: 'emerald',
    badgeText: 'Biography',
    createdAt: 214,
  },
  {
    id: 'bio-najik',
    title: 'Nazik al-Malaika (نازك الملائكة)',
    subtitle: 'Pioneer of Modern Arabic Metre & Critical Theory',
    link: 'biography-najik.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'GraduationCap',
    colorTheme: 'purple',
    badgeText: 'Biography',
    createdAt: 215,
  },
  {
    id: 'bio-shukri',
    title: 'Abd al-Rahman Shukri (عبد الرحمن شكري)',
    subtitle: 'Diwan School Founder, Psychology of Modern Arabic Poetry',
    link: 'biography-shukri.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'GraduationCap',
    colorTheme: 'indigo',
    badgeText: 'Biography',
    createdAt: 216,
  },
];

const INITIAL_COURSE_405_CHILDREN: ArchiveCardButton[] = [
  {
    id: 'course-405-interactive',
    title: 'Course-405 Interactive Reader',
    subtitle: 'Modern Poetry II with Line-by-Line Audio Karaoke, Notes & Vocabulary',
    link: 'course-405.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'Sparkles',
    colorTheme: 'emerald',
    badgeText: 'Interactive Reader',
    createdAt: 220,
  },
  {
    id: 'course-405-poems-folder',
    title: 'Syllabus Poems (القصائد المقررة)',
    subtitle: '9 Selected Classical & Modern Poems with Bengali Translation',
    targetType: 'folder',
    children: INITIAL_POEMS_SUBFOLDERS,
    iconName: 'BookOpen',
    colorTheme: 'emerald',
    badgeText: '9 Poems',
    createdAt: 221,
  },
  {
    id: 'course-405-biographies-folder',
    title: 'Poet Biographies (تراجم الشعراء)',
    subtitle: 'Detailed Academic Profiles of 6 Master Arabic Poets',
    targetType: 'folder',
    children: INITIAL_BIOGRAPHIES_SUBFOLDERS,
    iconName: 'GraduationCap',
    colorTheme: 'blue',
    badgeText: '6 Biographies',
    createdAt: 222,
  },
];

const INITIAL_COURSE_406_CHILDREN: ArchiveCardButton[] = [
  {
    id: 'course-406-portal',
    title: 'Course-406 Interactive Bank & Exercises',
    subtitle: 'At-Tarjamah • Arabic-Bengali-English Trilingual Terminology Bank',
    link: 'course-406.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'Layers',
    colorTheme: 'blue',
    badgeText: 'Portal',
    createdAt: 310,
  },
  {
    id: 'nure-alam-steps',
    title: 'Steps of Translation by Dr. Nure Alam',
    subtitle: 'Core Methodology, Rules & Structural Principles for Arabic-Bengali Translation',
    link: 'sub-pages/Nure Alam sir - Steps of Translation.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'FileText',
    colorTheme: 'blue',
    badgeText: 'Lecture Note',
    createdAt: 311,
  },
  {
    id: 'nure-alam-academic-steps',
    title: 'Steps of Academic Translation by Dr. Nure Alam',
    subtitle: 'Advanced Academic Terminology & Translation Techniques Guide',
    link: 'sub-pages/Nure Alam sir - Steps of Academic Translation.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'FileText',
    colorTheme: 'blue',
    badgeText: 'Lecture Note',
    createdAt: 312,
  },
  {
    id: 'ehsan-post-mid-notes',
    title: 'Dr. Ehsan Post-Mid Lecture Notes (1–3)',
    subtitle: 'Comprehensive Terminology, Sentence Translation Drills & Analysis',
    link: 'sub-pages/Ehsan-sir-after-mid-1-3-notes.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'BookOpen',
    colorTheme: 'indigo',
    badgeText: 'Lecture Note',
    createdAt: 313,
  },
  {
    id: 'monkeypox-translation',
    title: 'Monkeypox Clinical Translation',
    subtitle: 'Specialized Medical & Scientific Article Arabic Translation Exercise',
    link: 'sub-pages/Translation - Monkeypox.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'FileText',
    colorTheme: 'purple',
    badgeText: 'Translation',
    createdAt: 314,
  },
];

const INITIAL_COURSE_407_CHILDREN: ArchiveCardButton[] = [
  {
    id: 'course-407-portal',
    title: 'Course-407: Arabic Literary Criticism Portal',
    subtitle: 'Naqd al-Adab • Critical Schools, Theories & Department Syllabus',
    link: 'course-407.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'FileText',
    colorTheme: 'purple',
    badgeText: 'Portal',
    createdAt: 320,
  },
  {
    id: 'course-407-note-4',
    title: 'Special Note 4: Naqd al-Adab (Modern Arabic Criticism)',
    subtitle: 'In-Depth Analysis of Modern Arabic Literary Criticism Movements & Concepts',
    link: 'course-407-note-4.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'FileText',
    colorTheme: 'purple',
    badgeText: 'Special Note',
    createdAt: 321,
  },
];

const INITIAL_COURSE_408_CHILDREN: ArchiveCardButton[] = [
  {
    id: 'course-408-portal',
    title: 'Course-408 (B): Social Research & Project Portal',
    subtitle: 'Manhaj al-Baḥth • Research Methodology, DU Project Guidelines & Tools',
    link: 'course-408.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'Compass',
    colorTheme: 'indigo',
    badgeText: 'Portal',
    createdAt: 330,
  },
  {
    id: 'du-academic-project-guide',
    title: 'DU Academic Social Research Project Guide',
    subtitle: 'Complete Formatting, Proposal Submission & Thesis Methodology Manual',
    link: 'project-DU.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'Award',
    colorTheme: 'indigo',
    badgeText: 'Project Guide',
    createdAt: 331,
  },
];

const INITIAL_ACADEMIC_SUBFOLDERS: ArchiveCardButton[] = [
  {
    id: 'academic-course-405',
    title: 'Course-405: Modern Poetry II',
    subtitle: 'Al-Shi‘r al-Hadith • Interactive Karaoke, Poems & Biographies',
    targetType: 'folder',
    children: INITIAL_COURSE_405_CHILDREN,
    iconName: 'BookOpen',
    colorTheme: 'emerald',
    badgeText: 'Modern Poetry',
    createdAt: 301,
  },
  {
    id: 'academic-course-406',
    title: 'Course-406: Terminology through Translation',
    subtitle: 'At-Tarjamah • Nure Alam & Ehsan Notes, Monkeypox & Terminology Bank',
    targetType: 'folder',
    children: INITIAL_COURSE_406_CHILDREN,
    iconName: 'Layers',
    colorTheme: 'blue',
    badgeText: 'Translation',
    createdAt: 302,
  },
  {
    id: 'academic-course-407',
    title: 'Course-407: Arabic Literary Criticism',
    subtitle: 'Naqd al-Adab • Critical Movements, Modern Schools & Special Note 4',
    targetType: 'folder',
    children: INITIAL_COURSE_407_CHILDREN,
    iconName: 'FileText',
    colorTheme: 'purple',
    badgeText: 'Criticism',
    createdAt: 303,
  },
  {
    id: 'academic-course-408',
    title: 'Course-408 (B): Social Research & Project',
    subtitle: 'Manhaj al-Baḥth • Research Methodology, DU Project Guidelines & Tools',
    targetType: 'folder',
    children: INITIAL_COURSE_408_CHILDREN,
    iconName: 'Compass',
    colorTheme: 'indigo',
    badgeText: 'Research',
    createdAt: 304,
  },
  {
    id: 'academic-pq-2017-21',
    title: 'Previous Questions (2017–2021)',
    subtitle: '8th Semester Complete Question Collection PDF Archive',
    link: 'https://drive.google.com/file/d/1I9fn2ROCa7a-jrNZ9U0KXK8jKznh378D/view?usp=sharing',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'Award',
    colorTheme: 'rose',
    badgeText: 'Drive PDF',
    createdAt: 305,
  },
  {
    id: 'academic-pq-2021-23',
    title: 'Previous Questions (2021–2023)',
    subtitle: '8th Semester Recent Examination Papers PDF Archive',
    link: 'https://drive.google.com/file/d/1A6asIfVsu2LiVqg0lozhS075gF-GvT_-/view?usp=sharing',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'Award',
    colorTheme: 'rose',
    badgeText: 'Drive PDF',
    createdAt: 306,
  },
  {
    id: 'academic-overview-full',
    title: 'All Academic Courses & Notices',
    subtitle: 'All-in-One 8th Semester Academic Portal & Department Notice Board',
    link: 'academic.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'GraduationCap',
    colorTheme: 'emerald',
    badgeText: 'Full Page',
    createdAt: 307,
  },
];

const INITIAL_ENGLISH_POETS_SUBFOLDERS: ArchiveCardButton[] = [
  {
    id: 'english-archive-portal',
    title: 'English Literature Archive Portal',
    subtitle: 'Comprehensive Literary Periods, Master Authors, Analyses & MCQs',
    link: 'EnglishPoets/english_literature_archive.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'BookOpen',
    colorTheme: 'blue',
    badgeText: 'Portal',
    createdAt: 401,
  },
  {
    id: 'poet-shakespeare',
    title: 'William Shakespeare (উইলিয়াম শেকসপিয়র)',
    subtitle: 'The Bard of Avon • Complete Life, 38 Plays, 154 Sonnets & Quotes',
    link: 'EnglishPoets/note_on_william_shakespeare_emam_mehedi.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'BookOpen',
    colorTheme: 'purple',
    badgeText: 'Master Note',
    createdAt: 402,
  },
  {
    id: 'poet-milton',
    title: 'John Milton (জন মিল্টন)',
    subtitle: 'Paradise Lost, Epic Poetry, Biography & Literary Contribution',
    link: 'EnglishPoets/John Milton.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'BookOpen',
    colorTheme: 'blue',
    badgeText: 'Biography',
    createdAt: 403,
  },
  {
    id: 'poet-milton-mcq',
    title: 'John Milton MCQ Quiz',
    subtitle: 'Practice Questions, Model Tests & BCS Exam Preparation',
    link: 'EnglishPoets/John Milton mcq.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'Sparkles',
    colorTheme: 'blue',
    badgeText: 'Quiz Test',
    createdAt: 404,
  },
  {
    id: 'poet-yeats',
    title: 'W.B. Yeats (ডব্লিউ বি ইয়েটস)',
    subtitle: 'Irish Literary Revival, Modernist Poetry, Nobel Laureate Profile',
    link: 'EnglishPoets/W.B. Yeats.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'BookOpen',
    colorTheme: 'emerald',
    badgeText: 'Biography',
    createdAt: 405,
  },
  {
    id: 'poet-yeats-mcq',
    title: 'W.B. Yeats MCQ Quiz',
    subtitle: 'Interactive Model Test, Past Questions & Analytical Solutions',
    link: 'EnglishPoets/W.B. Yeats MCQ.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'Sparkles',
    colorTheme: 'emerald',
    badgeText: 'Quiz Test',
    createdAt: 406,
  },
  {
    id: 'poet-keats',
    title: 'John Keats (জন কিটস)',
    subtitle: 'Romantic Ode Master • Beauty is Truth, Life & Major Works',
    link: 'EnglishPoets/note_on_john_keats_emam_mehedi.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'BookOpen',
    colorTheme: 'rose',
    badgeText: 'Master Note',
    createdAt: 407,
  },
  {
    id: 'poet-wordsworth',
    title: 'William Wordsworth (উইলিয়াম ওয়ার্ডসওয়ার্থ)',
    subtitle: 'Poet of Nature, Lyrical Ballads, Romantic Era Pioneer',
    link: 'EnglishPoets/note_on_william_wordsworth_emam_mehedi.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'BookOpen',
    colorTheme: 'emerald',
    badgeText: 'Master Note',
    createdAt: 408,
  },
  {
    id: 'poet-shelley',
    title: 'P.B. Shelley (পি বি শেলি)',
    subtitle: 'Ode to the West Wind, Revolutionary Idealism & Romantic Spirit',
    link: 'EnglishPoets/note_on_p_b_shelley_emam_mehedi.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'BookOpen',
    colorTheme: 'indigo',
    badgeText: 'Master Note',
    createdAt: 409,
  },
  {
    id: 'poet-byron',
    title: 'Lord Byron (লর্ড বায়রন)',
    subtitle: 'Byronic Hero, Don Juan, Romanticism & Dramatic Life',
    link: 'EnglishPoets/note_on_lord_byron_emam_mehedi.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'BookOpen',
    colorTheme: 'purple',
    badgeText: 'Master Note',
    createdAt: 410,
  },
  {
    id: 'poet-eliot',
    title: 'T.S. Eliot (টি এস এলিয়ট)',
    subtitle: 'The Waste Land, Modernist Revolution, Objective Correlative',
    link: 'EnglishPoets/note_on_t_s_eliot_emam_mehedi.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'BookOpen',
    colorTheme: 'blue',
    badgeText: 'Master Note',
    createdAt: 411,
  },
  {
    id: 'poet-browning',
    title: 'Robert Browning (রবার্ট ব্রাউনিং)',
    subtitle: 'Dramatic Monologue Pioneer, Victorian Era Master Profile',
    link: 'EnglishPoets/Robert Browning.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'BookOpen',
    colorTheme: 'amber',
    badgeText: 'Biography',
    createdAt: 412,
  },
  {
    id: 'poets-all-hub',
    title: 'All 50+ English Poets Directory',
    subtitle: 'Complete Chronological List of English & American Literary Masters',
    link: 'EnglishPoets.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'GraduationCap',
    colorTheme: 'blue',
    badgeText: '50+ Poets',
    createdAt: 413,
  },
];

const INITIAL_VOCABULARY_SUBFOLDERS: ArchiveCardButton[] = [
  {
    id: 'vocab-day-1',
    title: 'Day 01: Daily Vocabulary',
    subtitle: 'Trilingual Vocabulary Bank with Pronunciation, Meaning & Usage',
    link: 'vocabs/day1.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'BookOpen',
    colorTheme: 'emerald',
    badgeText: 'Lesson 01',
    createdAt: 501,
  },
  {
    id: 'vocab-day-2',
    title: 'Day 02: Daily Vocabulary',
    subtitle: 'Key Academic & Everyday Words with Sentence Examples',
    link: 'vocabs/day2.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'BookOpen',
    colorTheme: 'emerald',
    badgeText: 'Lesson 02',
    createdAt: 502,
  },
  {
    id: 'vocab-day-3',
    title: 'Day 03: Daily Vocabulary',
    subtitle: 'Synonyms, Antonyms & Contextual Usage Drills',
    link: 'vocabs/day3.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'BookOpen',
    colorTheme: 'emerald',
    badgeText: 'Lesson 03',
    createdAt: 503,
  },
  {
    id: 'vocab-day-4',
    title: 'Day 04: Daily Vocabulary',
    subtitle: 'Arabic-Bengali-English Trilingual Study Flashcards',
    link: 'vocabs/day4.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'BookOpen',
    colorTheme: 'emerald',
    badgeText: 'Lesson 04',
    createdAt: 504,
  },
  {
    id: 'vocab-day-5',
    title: 'Day 05: Daily Vocabulary',
    subtitle: 'Competitive Exam & BCS High-Frequency Words',
    link: 'vocabs/day5.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'BookOpen',
    colorTheme: 'emerald',
    badgeText: 'Lesson 05',
    createdAt: 505,
  },
  {
    id: 'vocab-day-6',
    title: 'Day 06: Daily Vocabulary',
    subtitle: 'Idiomatic Expressions & Common Collocations',
    link: 'vocabs/day6.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'BookOpen',
    colorTheme: 'emerald',
    badgeText: 'Lesson 06',
    createdAt: 506,
  },
  {
    id: 'vocab-day-7',
    title: 'Day 07: Daily Vocabulary',
    subtitle: 'Comprehensive Daily Language Vocabulary Lesson',
    link: 'vocabs/day7.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'BookOpen',
    colorTheme: 'emerald',
    badgeText: 'Lesson 07',
    createdAt: 507,
  },
  {
    id: 'vocab-day-8',
    title: 'Day 08: Daily Vocabulary',
    subtitle: 'Modern Linguistic Vocabulary and Definitions',
    link: 'vocabs/day8.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'BookOpen',
    colorTheme: 'emerald',
    badgeText: 'Lesson 08',
    createdAt: 508,
  },
  {
    id: 'vocab-day-9',
    title: 'Day 09: Daily Vocabulary',
    subtitle: 'Grammar and Syntax Focused Vocabulary Practice',
    link: 'vocabs/day9.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'BookOpen',
    colorTheme: 'emerald',
    badgeText: 'Lesson 09',
    createdAt: 509,
  },
  {
    id: 'vocab-day-10',
    title: 'Day 10: Daily Vocabulary',
    subtitle: 'Advanced Academic Vocabulary Drills',
    link: 'vocabs/day10.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'BookOpen',
    colorTheme: 'emerald',
    badgeText: 'Lesson 10',
    createdAt: 510,
  },
  {
    id: 'vocab-day-11',
    title: 'Day 11: Daily Vocabulary',
    subtitle: 'Reading Comprehension Vocabulary Boosters',
    link: 'vocabs/day11.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'BookOpen',
    colorTheme: 'emerald',
    badgeText: 'Lesson 11',
    createdAt: 511,
  },
  {
    id: 'vocab-day-12',
    title: 'Day 12: Daily Vocabulary',
    subtitle: 'Root Words, Prefixes and Suffixes',
    link: 'vocabs/day12.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'BookOpen',
    colorTheme: 'emerald',
    badgeText: 'Lesson 12',
    createdAt: 512,
  },
  {
    id: 'vocab-day-13',
    title: 'Day 13: Daily Vocabulary',
    subtitle: 'Interactive Vocabulary Drills and Translations',
    link: 'vocabs/day13.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'BookOpen',
    colorTheme: 'emerald',
    badgeText: 'Lesson 13',
    createdAt: 513,
  },
  {
    id: 'vocab-day-14',
    title: 'Day 14: Daily Vocabulary',
    subtitle: 'Fortnight Word Review & Self-Assessment Exercises',
    link: 'vocabs/day14.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'BookOpen',
    colorTheme: 'emerald',
    badgeText: 'Lesson 14',
    createdAt: 514,
  },
  {
    id: 'vocab-weekly-1',
    title: 'Weekly Vocabulary Review 01',
    subtitle: 'Cumulative Quiz, Synonyms-Antonyms Bank & Solutions',
    link: 'vocabs/weekly1.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'Sparkles',
    colorTheme: 'indigo',
    badgeText: 'Review 01',
    createdAt: 515,
  },
  {
    id: 'vocab-weekly-2',
    title: 'Weekly Vocabulary Review 02',
    subtitle: 'Full 2-Week Vocabulary Assessment & Model Test',
    link: 'vocabs/weekly2.html',
    targetType: 'url',
    openInNewTab: true,
    iconName: 'Sparkles',
    colorTheme: 'indigo',
    badgeText: 'Review 02',
    createdAt: 516,
  },
];

const INITIAL_ACADEMIC_CARD: ArchiveCardButton = {
  id: 'academic-card',
  title: 'Academic',
  subtitle: '8th Semester Department of Arabic • Modern Poetry, Translation, Criticism, Research & Question Papers',
  targetType: 'folder',
  children: INITIAL_ACADEMIC_SUBFOLDERS,
  iconName: 'GraduationCap',
  colorTheme: 'emerald',
  badgeText: 'DU Arabic',
  createdAt: 0,
};

const INITIAL_ENGLISH_POETS_CARD: ArchiveCardButton = {
  id: 'english-poets-card',
  title: 'English Literature & Poets',
  subtitle: '50+ English Literary Masters • Shakespeare, Milton, Yeats, Keats, Wordsworth, MCQs & Notes',
  targetType: 'folder',
  children: INITIAL_ENGLISH_POETS_SUBFOLDERS,
  iconName: 'BookOpen',
  colorTheme: 'blue',
  badgeText: '50+ Poets',
  createdAt: 10,
};

const INITIAL_VOCABULARY_CARD: ArchiveCardButton = {
  id: 'vocabulary-card',
  title: 'Daily Vocabularies',
  subtitle: 'Day 1–14 Daily Lessons, Weekly Reviews & Trilingual Language Bank',
  targetType: 'folder',
  children: INITIAL_VOCABULARY_SUBFOLDERS,
  iconName: 'BookOpen',
  colorTheme: 'emerald',
  badgeText: '14 Days',
  createdAt: 20,
};

const INITIAL_ICT_PERIPHERALS_CARD: ArchiveCardButton = {
  id: 'ict-peripherals-card',
  title: 'ICT & Computer Peripherals',
  subtitle: 'Input/Output Devices, Computer Architecture, Motherboard, Networking & Tech Notes',
  link: 'ict_peripherals.html',
  targetType: 'url',
  openInNewTab: true,
  iconName: 'Layers',
  colorTheme: 'indigo',
  badgeText: 'ICT Hub',
  createdAt: 30,
};

const INITIAL_SSC_CARD: ArchiveCardButton = {
  id: 'ssc-card',
  title: 'Educational Resources & SSC',
  subtitle: 'SSC Syllabi, Secondary School Board Questions, Textbooks & Educational Resources Hub',
  link: 'Resources.html',
  targetType: 'url',
  openInNewTab: true,
  iconName: 'GraduationCap',
  colorTheme: 'amber',
  badgeText: 'Resources',
  createdAt: 40,
};

const INITIAL_BCS_SUBFOLDERS: ArchiveCardButton[] = [
  {
    id: 'bcs-bangla-literature',
    title: 'Bangla Literature',
    subtitle: 'Ancient, Medieval & Modern Bengali Literature Notes & Questions',
    targetType: 'folder',
    children: [],
    iconName: 'BookOpen',
    colorTheme: 'emerald',
    badgeText: 'Literature',
    createdAt: 101,
  },
  {
    id: 'bcs-bangla-grammar',
    title: 'Bangla Grammar',
    subtitle: 'Bengali Grammar Rules, Phonetics, Syntax & Vocabulary',
    targetType: 'folder',
    children: [],
    iconName: 'FileText',
    colorTheme: 'emerald',
    badgeText: 'Grammar',
    createdAt: 102,
  },
  {
    id: 'bcs-english-literature',
    title: 'English Literature',
    subtitle: 'Literary Eras, Famous Authors, Dramas, Poetry & Key Quotes',
    targetType: 'folder',
    children: [],
    iconName: 'BookOpen',
    colorTheme: 'blue',
    badgeText: 'Literature',
    createdAt: 103,
  },
  {
    id: 'bcs-english-grammar',
    title: 'English Grammar',
    subtitle: 'Parts of Speech, Tense, Voice, Narration, Idioms & Prepositions',
    targetType: 'folder',
    children: [
      {
        id: 'english-grammar-master-note',
        title: 'English Grammar Master Revision Note (Interactive)',
        subtitle: 'Comprehensive BCS, Bank & University Admission Grammar Architecture',
        link: 'grammar/index.html',
        fileName: 'grammar/index.html',
        targetType: 'url',
        openInNewTab: true,
        iconName: 'FileText',
        colorTheme: 'blue',
        badgeText: 'Master Note',
        createdAt: 10401,
      },
      {
        id: 'english-grammar-static-note',
        title: 'English Grammar Master Revision Note (HTML Reference)',
        subtitle: 'Standalone Bengali & English Grammar Master Revision Sheet',
        link: 'grammar/english_grammar_master_revision_note.html',
        fileName: 'grammar/english_grammar_master_revision_note.html',
        targetType: 'url',
        openInNewTab: true,
        iconName: 'BookOpen',
        colorTheme: 'emerald',
        badgeText: 'HTML Note',
        createdAt: 10402,
      },
    ],
    iconName: 'FileText',
    colorTheme: 'blue',
    badgeText: 'Grammar',
    createdAt: 104,
  },
  {
    id: 'bcs-mathematics',
    title: 'Mathematics',
    subtitle: 'Arithmetic, Algebra, Geometry, Trigonometry & Shortcuts',
    targetType: 'folder',
    children: [],
    iconName: 'Sparkles',
    colorTheme: 'indigo',
    badgeText: 'Math',
    createdAt: 105,
  },
  {
    id: 'bcs-science',
    title: 'Science',
    subtitle: 'General Science, Physics, Chemistry, Biology & Everyday Science',
    targetType: 'folder',
    children: [],
    iconName: 'Compass',
    colorTheme: 'purple',
    badgeText: 'Science',
    createdAt: 106,
  },
  {
    id: 'bcs-ict',
    title: 'ICT',
    subtitle: 'Information and Communication Technology, Networks & Internet',
    targetType: 'folder',
    children: [],
    iconName: 'Layers',
    colorTheme: 'indigo',
    badgeText: 'ICT',
    createdAt: 107,
  },
  {
    id: 'bcs-gk-bangladesh',
    title: 'GK (Bangladesh)',
    subtitle: 'History, Liberation War, Constitution, Economy & Current Affairs',
    targetType: 'folder',
    children: [],
    iconName: 'Award',
    colorTheme: 'rose',
    badgeText: 'Affairs',
    createdAt: 108,
  },
  {
    id: 'bcs-gk-international',
    title: 'GK (International)',
    subtitle: 'World Geography, Treaties, Global Organizations & World News',
    targetType: 'folder',
    children: [],
    iconName: 'Globe',
    colorTheme: 'blue',
    badgeText: 'Global',
    createdAt: 109,
  },
  {
    id: 'bcs-computer',
    title: 'Computer',
    subtitle: 'Hardware, Software, Operating Systems, Database & Cloud Concepts',
    targetType: 'folder',
    children: [],
    iconName: 'Layers',
    colorTheme: 'emerald',
    badgeText: 'Tech',
    createdAt: 110,
  },
  {
    id: 'bcs-mental-ability',
    title: 'Mental Ability',
    subtitle: 'Logical Reasoning, Spatial Orientation, Verbal & Numerical Logic',
    targetType: 'folder',
    children: [],
    iconName: 'Sparkles',
    colorTheme: 'amber',
    badgeText: 'Analytical',
    createdAt: 111,
  },
  {
    id: 'bcs-morality-governance',
    title: 'Morality and Good Governance',
    subtitle: 'Ethics, Morals, Integrity, Governance Principles & Values',
    targetType: 'folder',
    children: [],
    iconName: 'GraduationCap',
    colorTheme: 'purple',
    badgeText: 'Ethics',
    createdAt: 112,
  },
  {
    id: 'bcs-geography',
    title: 'Geography',
    subtitle: 'Geography of Bangladesh and World, Environment & Disaster Mgmt',
    targetType: 'folder',
    children: [],
    iconName: 'Compass',
    colorTheme: 'emerald',
    badgeText: 'Geography',
    createdAt: 113,
  },
];

const INITIAL_BCS_CARD: ArchiveCardButton = {
  id: 'bcs-card',
  title: 'BCS',
  subtitle: 'Bangladesh Civil Service Preliminary, Written & Viva Preparation Hub',
  targetType: 'folder',
  children: INITIAL_BCS_SUBFOLDERS,
  iconName: 'Briefcase',
  colorTheme: 'emerald',
  badgeText: '13 Subjects',
  createdAt: 1,
};

const INITIAL_CARDS: ArchiveCardButton[] = [
  INITIAL_ACADEMIC_CARD,
  INITIAL_ENGLISH_POETS_CARD,
  INITIAL_VOCABULARY_CARD,
  INITIAL_BCS_CARD,
  INITIAL_ICT_PERIPHERALS_CARD,
  INITIAL_SSC_CARD,
];

// Helper to make sure all core cards and folders exist
function ensureCompleteTree(cards: ArchiveCardButton[]): ArchiveCardButton[] {
  if (!Array.isArray(cards) || cards.length === 0) {
    return INITIAL_CARDS;
  }

  let result = [...cards];

  // 1. Ensure Academic Card is present with valid children
  const academicIdx = result.findIndex(
    (c) => c.id === 'academic-card' || c.title?.trim().toLowerCase() === 'academic'
  );
  if (academicIdx === -1) {
    result.unshift(INITIAL_ACADEMIC_CARD);
  } else {
    const existing = result[academicIdx];
    if (!existing.children || existing.children.length === 0) {
      result[academicIdx] = {
        ...INITIAL_ACADEMIC_CARD,
        ...existing,
        children: INITIAL_ACADEMIC_SUBFOLDERS,
        targetType: 'folder',
      };
    }
  }

  // 2. Ensure English Poets Card
  const englishIdx = result.findIndex(
    (c) =>
      c.id === 'english-poets-card' ||
      c.title?.toLowerCase().includes('english poet') ||
      c.title?.toLowerCase().includes('english literature')
  );
  if (englishIdx === -1) {
    result.push(INITIAL_ENGLISH_POETS_CARD);
  }

  // 3. Ensure Vocabulary Card
  const vocabIdx = result.findIndex(
    (c) => c.id === 'vocabulary-card' || c.title?.toLowerCase().includes('vocabulary')
  );
  if (vocabIdx === -1) {
    result.push(INITIAL_VOCABULARY_CARD);
  }

  // 4. Ensure BCS Card
  const bcsIdx = result.findIndex(
    (c) => c.id === 'bcs-card' || c.title?.trim().toLowerCase() === 'bcs'
  );
  if (bcsIdx === -1) {
    result.push(INITIAL_BCS_CARD);
  } else if (!result[bcsIdx].children || result[bcsIdx].children.length === 0) {
    result[bcsIdx] = {
      ...result[bcsIdx],
      targetType: 'folder',
      children: INITIAL_BCS_SUBFOLDERS,
    };
  }

  // 5. Ensure ICT Peripherals Card
  const ictIdx = result.findIndex(
    (c) => c.id === 'ict-peripherals-card' || c.title?.toLowerCase().includes('ict')
  );
  if (ictIdx === -1) {
    result.push(INITIAL_ICT_PERIPHERALS_CARD);
  }

  // 6. Ensure SSC / Resources Card
  const sscIdx = result.findIndex(
    (c) =>
      c.id === 'ssc-card' ||
      c.title?.toLowerCase() === 'ssc' ||
      c.title?.toLowerCase().includes('resource')
  );
  if (sscIdx === -1) {
    result.push(INITIAL_SSC_CARD);
  }

  return result;
}

const THEME_STYLES: Record<
  string,
  {
    dark: {
      bg: string;
      border: string;
      hoverBorder: string;
      iconBg: string;
      iconColor: string;
      badgeBg: string;
      badgeText: string;
      buttonBg: string;
      buttonHover: string;
      titleColor: string;
      titleHover: string;
    };
    light: {
      bg: string;
      border: string;
      hoverBorder: string;
      iconBg: string;
      iconColor: string;
      badgeBg: string;
      badgeText: string;
      buttonBg: string;
      buttonHover: string;
      titleColor: string;
      titleHover: string;
    };
  }
> = {
  emerald: {
    dark: {
      bg: 'from-emerald-950/40 via-gray-900 to-gray-900',
      border: 'border-emerald-500/30',
      hoverBorder: 'hover:border-emerald-400',
      iconBg: 'bg-emerald-500/20',
      iconColor: 'text-emerald-400',
      badgeBg: 'bg-emerald-500/20 border-emerald-500/30',
      badgeText: 'text-emerald-300',
      buttonBg: 'bg-gray-800 border-gray-700 text-white',
      buttonHover: 'group-hover:bg-emerald-500 group-hover:text-white group-hover:border-emerald-500',
      titleColor: 'text-white',
      titleHover: 'group-hover:text-emerald-300',
    },
    light: {
      bg: 'from-emerald-50/80 via-white to-slate-50/90',
      border: 'border-emerald-200/90',
      hoverBorder: 'hover:border-emerald-500',
      iconBg: 'bg-emerald-100/90',
      iconColor: 'text-emerald-700',
      badgeBg: 'bg-emerald-100 border-emerald-300',
      badgeText: 'text-emerald-800',
      buttonBg: 'bg-slate-100 border-slate-200 text-slate-800',
      buttonHover: 'group-hover:bg-emerald-600 group-hover:text-white group-hover:border-emerald-600',
      titleColor: 'text-slate-900',
      titleHover: 'group-hover:text-emerald-700',
    },
  },
  blue: {
    dark: {
      bg: 'from-blue-950/40 via-gray-900 to-gray-900',
      border: 'border-blue-500/30',
      hoverBorder: 'hover:border-blue-400',
      iconBg: 'bg-blue-500/20',
      iconColor: 'text-blue-400',
      badgeBg: 'bg-blue-500/20 border-blue-500/30',
      badgeText: 'text-blue-300',
      buttonBg: 'bg-gray-800 border-gray-700 text-white',
      buttonHover: 'group-hover:bg-blue-500 group-hover:text-white group-hover:border-blue-500',
      titleColor: 'text-white',
      titleHover: 'group-hover:text-blue-300',
    },
    light: {
      bg: 'from-blue-50/80 via-white to-slate-50/90',
      border: 'border-blue-200/90',
      hoverBorder: 'hover:border-blue-500',
      iconBg: 'bg-blue-100/90',
      iconColor: 'text-blue-700',
      badgeBg: 'bg-blue-100 border-blue-300',
      badgeText: 'text-blue-800',
      buttonBg: 'bg-slate-100 border-slate-200 text-slate-800',
      buttonHover: 'group-hover:bg-blue-600 group-hover:text-white group-hover:border-blue-600',
      titleColor: 'text-slate-900',
      titleHover: 'group-hover:text-blue-700',
    },
  },
  indigo: {
    dark: {
      bg: 'from-indigo-950/40 via-gray-900 to-gray-900',
      border: 'border-indigo-500/30',
      hoverBorder: 'hover:border-indigo-400',
      iconBg: 'bg-indigo-500/20',
      iconColor: 'text-indigo-400',
      badgeBg: 'bg-indigo-500/20 border-indigo-500/30',
      badgeText: 'text-indigo-300',
      buttonBg: 'bg-gray-800 border-gray-700 text-white',
      buttonHover: 'group-hover:bg-indigo-500 group-hover:text-white group-hover:border-indigo-500',
      titleColor: 'text-white',
      titleHover: 'group-hover:text-indigo-300',
    },
    light: {
      bg: 'from-indigo-50/80 via-white to-slate-50/90',
      border: 'border-indigo-200/90',
      hoverBorder: 'hover:border-indigo-500',
      iconBg: 'bg-indigo-100/90',
      iconColor: 'text-indigo-700',
      badgeBg: 'bg-indigo-100 border-indigo-300',
      badgeText: 'text-indigo-800',
      buttonBg: 'bg-slate-100 border-slate-200 text-slate-800',
      buttonHover: 'group-hover:bg-indigo-600 group-hover:text-white group-hover:border-indigo-600',
      titleColor: 'text-slate-900',
      titleHover: 'group-hover:text-indigo-700',
    },
  },
  purple: {
    dark: {
      bg: 'from-purple-950/40 via-gray-900 to-gray-900',
      border: 'border-purple-500/30',
      hoverBorder: 'hover:border-purple-400',
      iconBg: 'bg-purple-500/20',
      iconColor: 'text-purple-400',
      badgeBg: 'bg-purple-500/20 border-purple-500/30',
      badgeText: 'text-purple-300',
      buttonBg: 'bg-gray-800 border-gray-700 text-white',
      buttonHover: 'group-hover:bg-purple-500 group-hover:text-white group-hover:border-purple-500',
      titleColor: 'text-white',
      titleHover: 'group-hover:text-purple-300',
    },
    light: {
      bg: 'from-purple-50/80 via-white to-slate-50/90',
      border: 'border-purple-200/90',
      hoverBorder: 'hover:border-purple-500',
      iconBg: 'bg-purple-100/90',
      iconColor: 'text-purple-700',
      badgeBg: 'bg-purple-100 border-purple-300',
      badgeText: 'text-purple-800',
      buttonBg: 'bg-slate-100 border-slate-200 text-slate-800',
      buttonHover: 'group-hover:bg-purple-600 group-hover:text-white group-hover:border-purple-600',
      titleColor: 'text-slate-900',
      titleHover: 'group-hover:text-purple-700',
    },
  },
  amber: {
    dark: {
      bg: 'from-amber-950/40 via-gray-900 to-gray-900',
      border: 'border-amber-500/30',
      hoverBorder: 'hover:border-amber-400',
      iconBg: 'bg-amber-500/20',
      iconColor: 'text-amber-400',
      badgeBg: 'bg-amber-500/20 border-amber-500/30',
      badgeText: 'text-amber-300',
      buttonBg: 'bg-gray-800 border-gray-700 text-white',
      buttonHover: 'group-hover:bg-amber-500 group-hover:text-white group-hover:border-amber-500',
      titleColor: 'text-white',
      titleHover: 'group-hover:text-amber-300',
    },
    light: {
      bg: 'from-amber-50/80 via-white to-slate-50/90',
      border: 'border-amber-200/90',
      hoverBorder: 'hover:border-amber-500',
      iconBg: 'bg-amber-100/90',
      iconColor: 'text-amber-700',
      badgeBg: 'bg-amber-100 border-amber-300',
      badgeText: 'text-amber-800',
      buttonBg: 'bg-slate-100 border-slate-200 text-slate-800',
      buttonHover: 'group-hover:bg-amber-600 group-hover:text-white group-hover:border-amber-600',
      titleColor: 'text-slate-900',
      titleHover: 'group-hover:text-amber-700',
    },
  },
  rose: {
    dark: {
      bg: 'from-rose-950/40 via-gray-900 to-gray-900',
      border: 'border-rose-500/30',
      hoverBorder: 'hover:border-rose-400',
      iconBg: 'bg-rose-500/20',
      iconColor: 'text-rose-400',
      badgeBg: 'bg-rose-500/20 border-rose-500/30',
      badgeText: 'text-rose-300',
      buttonBg: 'bg-gray-800 border-gray-700 text-white',
      buttonHover: 'group-hover:bg-rose-500 group-hover:text-white group-hover:border-rose-500',
      titleColor: 'text-white',
      titleHover: 'group-hover:text-rose-300',
    },
    light: {
      bg: 'from-rose-50/80 via-white to-slate-50/90',
      border: 'border-rose-200/90',
      hoverBorder: 'hover:border-rose-500',
      iconBg: 'bg-rose-100/90',
      iconColor: 'text-rose-700',
      badgeBg: 'bg-rose-100 border-rose-300',
      badgeText: 'text-rose-800',
      buttonBg: 'bg-slate-100 border-slate-200 text-slate-800',
      buttonHover: 'group-hover:bg-rose-600 group-hover:text-white group-hover:border-rose-600',
      titleColor: 'text-slate-900',
      titleHover: 'group-hover:text-rose-700',
    },
  },
};

// Helper: Deeply find a card by ID within a nested tree
const findCardDeep = (cards: ArchiveCardButton[], id: string): ArchiveCardButton | null => {
  for (const card of cards) {
    if (card.id === id) return card;
    if (card.children && card.children.length > 0) {
      const found = findCardDeep(card.children, id);
      if (found) return found;
    }
  }
  return null;
};

// Helper: Get list of cards at the current folder path
const getCardsAtPath = (rootCards: ArchiveCardButton[], folderPath: string[]): ArchiveCardButton[] => {
  let currentList = rootCards;
  for (const folderId of folderPath) {
    const parent = currentList.find((c) => c.id === folderId);
    if (parent && parent.children) {
      currentList = parent.children;
    } else {
      return [];
    }
  }
  return currentList;
};

// Helper: Deeply update cards at the specified folder path
const updateCardsAtPath = (
  rootCards: ArchiveCardButton[],
  folderPath: string[],
  newChildList: ArchiveCardButton[]
): ArchiveCardButton[] => {
  if (folderPath.length === 0) {
    return newChildList;
  }

  const [currentId, ...restPath] = folderPath;
  return rootCards.map((card) => {
    if (card.id === currentId) {
      const currentChildren = card.children || [];
      const updatedChildren =
        restPath.length === 0
          ? newChildList
          : updateCardsAtPath(currentChildren, restPath, newChildList);
      return {
        ...card,
        children: updatedChildren,
      };
    }
    return card;
  });
};

// Helper: Remove a card by ID at a specific folder path
const removeCardAtPath = (
  rootCards: ArchiveCardButton[],
  folderPath: string[],
  cardId: string
): ArchiveCardButton[] => {
  const list = getCardsAtPath(rootCards, folderPath);
  return updateCardsAtPath(
    rootCards,
    folderPath,
    list.filter((c) => c.id !== cardId)
  );
};

// Helper: Insert/append a card at a specific folder path
const insertCardAtPath = (
  rootCards: ArchiveCardButton[],
  folderPath: string[],
  card: ArchiveCardButton
): ArchiveCardButton[] => {
  const list = getCardsAtPath(rootCards, folderPath);
  return updateCardsAtPath(rootCards, folderPath, [...list, card]);
};

// Helper: Apply Drive folder IDs onto matching folder nodes in tree
const applyDriveFolderIdsToTree = (
  nodes: ArchiveCardButton[],
  folderIdsMap: Record<string, string>
): ArchiveCardButton[] => {
  if (!folderIdsMap || Object.keys(folderIdsMap).length === 0) return nodes;
  return nodes.map((n) => ({
    ...n,
    driveFolderId: folderIdsMap[n.id] || n.driveFolderId,
    children: n.children ? applyDriveFolderIdsToTree(n.children, folderIdsMap) : n.children,
  }));
};

// Helper: Check if a card or any of its parent folders is marked as Secured
const isCardOrPathSecured = (
  card: ArchiveCardButton | null | undefined,
  folderPath: string[],
  root: ArchiveCardButton[]
): boolean => {
  if (card?.isSecured) return true;
  let list = root;
  for (const id of folderPath) {
    const folder = list.find((c) => c.id === id);
    if (folder?.isSecured) return true;
    list = folder?.children || [];
  }
  return false;
};

// Helper: Collect effective approved emails for a card + its ancestor folders
const getEffectiveAllowedEmails = (
  card: ArchiveCardButton | null | undefined,
  folderPath: string[],
  root: ArchiveCardButton[],
  globalApproved: string[]
): string[] => {
  const emails = new Set<string>(
    (globalApproved || []).map((e) => e.trim().toLowerCase()).filter(Boolean)
  );
  let list = root;
  for (const id of folderPath) {
    const folder = list.find((c) => c.id === id);
    if (folder?.allowedEmails) {
      folder.allowedEmails.forEach((e) => emails.add(e.trim().toLowerCase()));
    }
    list = folder?.children || [];
  }
  if (card?.allowedEmails) {
    card.allowedEmails.forEach((e) => emails.add(e.trim().toLowerCase()));
  }
  return Array.from(emails);
};

// Helper: Check whether the current visitor/admin can open a card
const isUserAuthorizedForCard = (
  card: ArchiveCardButton,
  folderPath: string[],
  root: ArchiveCardButton[],
  userEmail: string | undefined,
  isDevMode: boolean,
  driveConfig: DriveConnectionConfig | null
): boolean => {
  if (!isCardOrPathSecured(card, folderPath, root)) return true;
  if (isDevMode) return true;
  const email = (userEmail || '').trim().toLowerCase();
  if (!email) return false;
  if (email === 'emammehedi17@gmail.com') return true;
  if (driveConfig?.driveEmail && email === driveConfig.driveEmail.toLowerCase()) return true;
  const allowed = getEffectiveAllowedEmails(card, folderPath, root, driveConfig?.approvedEmails || []);
  return allowed.includes(email);
};

// Helper: Collect all Drive file IDs within a card/folder subtree
const collectDriveIdsInSubtree = (
  card: ArchiveCardButton,
  inheritedSecured = false
): { driveFileId: string; isSecured: boolean; allowedEmails: string[] }[] => {
  const effectiveSecured = Boolean(card.isSecured || inheritedSecured);
  const items: { driveFileId: string; isSecured: boolean; allowedEmails: string[] }[] = [];
  if (card.driveFileId) {
    items.push({
      driveFileId: card.driveFileId,
      isSecured: effectiveSecured,
      allowedEmails: card.allowedEmails || [],
    });
  }
  if (card.children && card.children.length > 0) {
    for (const child of card.children) {
      items.push(...collectDriveIdsInSubtree(child, effectiveSecured));
    }
  }
  return items;
};

// Helper: Inject view-only anti-copy CSS/JS into inline HTML for non-admin approved viewers
const wrapHtmlViewOnly = (rawHtml: string): string => {
  const guard = `<style>html,body,*{user-select:none!important;-webkit-user-select:none!important;-webkit-touch-callout:none!important;}@media print{body{display:none!important;}}</style><script>(function(){document.addEventListener('contextmenu',function(e){e.preventDefault();});document.addEventListener('copy',function(e){e.preventDefault();});document.addEventListener('cut',function(e){e.preventDefault();});document.addEventListener('keydown',function(e){if((e.ctrlKey||e.metaKey)&&['c','s','p','u','a'].includes((e.key||'').toLowerCase())){e.preventDefault();}});})();</script>`;
  if (/<head[^>]*>/i.test(rawHtml)) {
    return rawHtml.replace(/<head[^>]*>/i, (m) => `${m}${guard}`);
  }
  return `${guard}${rawHtml}`;
};

// Helper: Convert title, filename, or slug to a clean URL-friendly slug
export const sanitizeSlug = (text: string): string => {
  if (!text) return '';
  const cleaned = text
    .toLowerCase()
    .trim()
    .replace(/[^\w\s.-]/g, '')
    .replace(/[\s-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned;
};

// Helper: Get canonical or custom slug for any card
export const getCardSlug = (card: ArchiveCardButton): string => {
  if (card.urlSlug && card.urlSlug.trim()) {
    const custom = sanitizeSlug(card.urlSlug.trim());
    if (custom) return custom;
  }
  if (card.fileName && card.fileName.trim()) {
    const file = sanitizeSlug(card.fileName.trim());
    if (file) return file;
  }
  const title = sanitizeSlug(card.title);
  if (title) return title;
  return sanitizeSlug(card.id) || card.id;
};

// Helper: Get the full shareable URL for a card given its lineage
export const getCardShareableUrl = (
  card: ArchiveCardButton,
  currentPath: string[],
  root: ArchiveCardButton[]
): string => {
  const origin =
    typeof window !== 'undefined' && window.location.origin
      ? window.location.origin
      : 'https://classcaddy.netlify.app';

  const segments: string[] = [];
  let currentList = root;

  for (const folderId of currentPath) {
    const folder = currentList.find((c) => c.id === folderId);
    if (folder) {
      segments.push(getCardSlug(folder));
      currentList = folder.children || [];
    }
  }

  // If card is an item inside the current folder
  if (!currentPath.includes(card.id)) {
    segments.push(getCardSlug(card));
  }

  return `${origin}/archives.html/${segments.join('/')}`;
};

// Helper: Get folder shareable path for history and URL synchronization
export const getFolderPathUrl = (
  currentPath: string[],
  root: ArchiveCardButton[]
): string => {
  if (currentPath.length === 0) {
    return '/archives.html';
  }

  const segments: string[] = [];
  let currentList = root;

  for (const folderId of currentPath) {
    const folder = currentList.find((c) => c.id === folderId);
    if (folder) {
      segments.push(getCardSlug(folder));
      currentList = folder.children || [];
    }
  }

  return `/archives.html/${segments.join('/')}`;
};

// =========================================================================
// HIGH-PERFORMANCE FILE STORAGE & INDEXEDDB ENGINE
// Solves Firestore 1MB document limit & localStorage 5MB quota
// Enables instant saving and retrieval of large PDFs, images, and files
// =========================================================================

const IDB_NAME = 'ClassCaddyFilesDB';
const IDB_STORE = 'files_store';
const IDB_VERSION = 1;
const FILE_CHUNK_SIZE = 400000; // 400KB chunks (safe, under 40% of Firestore 1MB limit)

const openFilesDB = (): Promise<IDBDatabase> => {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      return reject(new Error('IndexedDB not supported'));
    }
    const req = window.indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
};

export const idbGet = async (key: string): Promise<string | null> => {
  try {
    const idb = await openFilesDB();
    return new Promise((resolve) => {
      const tx = idb.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(key);
      req.onsuccess = () => resolve((req.result as string) || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
};

export const idbSet = async (key: string, value: string): Promise<void> => {
  try {
    const idb = await openFilesDB();
    return new Promise((resolve) => {
      const tx = idb.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore private mode restrictions
  }
};

export const idbDelete = async (key: string): Promise<void> => {
  try {
    const idb = await openFilesDB();
    return new Promise((resolve) => {
      const tx = idb.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {}
};

// Helper: Promise timeout guard to prevent Firestore exponential backoff from hanging the UI
const withTimeout = <T,>(promise: Promise<T>, ms: number, errMsg = 'Operation timed out'): Promise<T> => {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error(errMsg)), ms)),
  ]);
};

// Native Gzip compression using browser CompressionStream (cuts PDF & binary Base64 size by 50-80%)
export const compressData = async (data: string): Promise<string> => {
  if (typeof CompressionStream === 'undefined' || !data) return data;
  try {
    const encoder = new TextEncoder();
    const encoded = encoder.encode(data);
    const stream = new Response(encoded).body;
    if (!stream) return data;
    const compressedStream = stream.pipeThrough(new CompressionStream('gzip'));
    const compressedBytes = await new Response(compressedStream).arrayBuffer();

    let binary = '';
    const bytes = new Uint8Array(compressedBytes);
    const len = bytes.byteLength;
    for (let i = 0; i < len; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    const b64 = btoa(binary);
    return 'cmp:' + b64;
  } catch {
    return data;
  }
};

// Native Gzip decompression using browser DecompressionStream
export const decompressData = async (data: string): Promise<string> => {
  if (!data || !data.startsWith('cmp:') || typeof DecompressionStream === 'undefined') {
    return data ? (data.startsWith('cmp:') ? data.slice(4) : data) : '';
  }
  try {
    const b64 = data.slice(4);
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const stream = new Response(bytes).body;
    if (!stream) return data;
    const decompressedStream = stream.pipeThrough(new DecompressionStream('gzip'));
    return await new Response(decompressedStream).text();
  } catch {
    return data.startsWith('cmp:') ? data.slice(4) : data;
  }
};

// Clean tree structure for storage: keeps metadata, strips large binary payloads from the global tree JSON
export const sanitizeTreeForTreeStorage = (cards: ArchiveCardButton[]): ArchiveCardButton[] => {
  return cards.map((card) => {
    const hasData = Boolean(card.fileData || card.htmlContent);
    const isSmallHtml = Boolean(card.htmlContent && card.htmlContent.length < 50000);

    const sanitized: ArchiveCardButton = {
      ...card,
      hasFileData: hasData || card.hasFileData,
      // Keep small inline HTML directly in tree index for instant render
      htmlContent: isSmallHtml ? card.htmlContent : undefined,
      // Strip multi-megabyte binary payloads from the tree index to prevent Firestore & localStorage bloat
      fileData: undefined,
      children: card.children && card.children.length > 0 ? sanitizeTreeForTreeStorage(card.children) : card.children,
    };
    return sanitized;
  });
};

// Save a file payload to local IndexedDB (instant) and Firestore (with Gzip compression & quota safety)
export const saveFileToCloud = async (
  cardId: string,
  fileName: string,
  fileType: string,
  fileData: string,
  onProgress?: (status: string) => void
): Promise<void> => {
  if (!fileData) return;

  // 1. Save to local IndexedDB immediately (0ms lag, unlimited local storage quota)
  await idbSet(`file_${cardId}`, fileData);

  // 2. Compress payload to minimize Firestore write units and stay under free tier limits
  let payloadToSave = fileData;
  let isCompressed = false;
  try {
    const compressed = await compressData(fileData);
    if (compressed && compressed.length < fileData.length) {
      payloadToSave = compressed;
      isCompressed = true;
    }
  } catch {
    // Fallback to raw if compression unavailable
  }

  // 3. Save to Firestore with timeout protection and sequential chunking
  const CHUNK_SIZE = 500000; // 500KB safe chunk size
  try {
    if (payloadToSave.length < CHUNK_SIZE) {
      onProgress?.('Syncing file to Firebase...');
      const fileDocRef = doc(db, 'archive_settings', `file_${cardId}`);
      await withTimeout(
        setDoc(fileDocRef, {
          cardId,
          fileName,
          fileType,
          isChunked: false,
          isCompressed,
          totalChunks: 1,
          data: payloadToSave,
          updatedAt: new Date().toISOString(),
        }),
        8000,
        'Cloud write timed out'
      );
    } else {
      const totalChunks = Math.ceil(payloadToSave.length / CHUNK_SIZE);
      const fileDocRef = doc(db, 'archive_settings', `file_${cardId}`);

      for (let i = 0; i < totalChunks; i++) {
        onProgress?.(`Syncing PDF chunk ${i + 1} of ${totalChunks}...`);
        const chunkStr = payloadToSave.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
        const chunkRef = doc(db, 'archive_settings', `file_${cardId}_c_${i}`);
        await withTimeout(
          setDoc(chunkRef, {
            cardId,
            chunkIndex: i,
            totalChunks,
            data: chunkStr,
            updatedAt: new Date().toISOString(),
          }),
          8000,
          `Chunk ${i + 1} write timed out`
        );
      }

      // Write file metadata descriptor after chunks are written
      await withTimeout(
        setDoc(fileDocRef, {
          cardId,
          fileName,
          fileType,
          isChunked: true,
          isCompressed,
          totalChunks,
          updatedAt: new Date().toISOString(),
        }),
        8000,
        'Descriptor write timed out'
      );
    }
  } catch (err: any) {
    console.warn('Firestore file sync notice (file is safely cached in IndexedDB):', err?.message || err);
  }
};

// Load file payload on-demand from memory, IndexedDB, or Firestore chunks
export const loadFileFromCloud = async (card: ArchiveCardButton): Promise<string> => {
  // 1. Check in-memory card object
  if (card.fileData) {
    return card.fileData;
  }
  if (card.htmlContent) {
    return card.htmlContent;
  }

  // 2. Check local IndexedDB cache (instant)
  const localData = await idbGet(`file_${card.id}`);
  if (localData) {
    card.fileData = localData;
    return localData;
  }

  // 3. Fetch from Firestore with timeout guard
  try {
    const fileDocRef = doc(db, 'archive_settings', `file_${card.id}`);
    const fileSnap = await withTimeout(getDoc(fileDocRef), 8000, 'Cloud read timed out');
    if (!fileSnap.exists()) {
      return '';
    }

    const fileDocData = fileSnap.data();
    if (!fileDocData) return '';

    let fullData = '';
    if (fileDocData.isChunked && typeof fileDocData.totalChunks === 'number') {
      const chunkPromises: Promise<any>[] = [];
      for (let i = 0; i < fileDocData.totalChunks; i++) {
        chunkPromises.push(
          withTimeout(getDoc(doc(db, 'archive_settings', `file_${card.id}_c_${i}`)), 8000, `Chunk ${i} read timed out`)
        );
      }
      const chunkSnaps = await Promise.all(chunkPromises);
      fullData = chunkSnaps.map((s) => s.data()?.data || '').join('');
    } else if (fileDocData.data) {
      fullData = fileDocData.data;
    }

    if (fullData) {
      if (fileDocData.isCompressed || fullData.startsWith('cmp:')) {
        fullData = await decompressData(fullData);
      }
      card.fileData = fullData;
      // Cache in IndexedDB for immediate subsequent opening
      await idbSet(`file_${card.id}`, fullData);
    }
    return fullData;
  } catch (err) {
    console.error(`Failed to load file ${card.id} from cloud:`, err);
    return '';
  }
};

// Delete a file payload from cloud and IndexedDB
export const deleteFileFromCloud = async (cardId: string): Promise<void> => {
  try {
    await idbDelete(`file_${cardId}`);
    const fileDocRef = doc(db, 'archive_settings', `file_${cardId}`);
    const snap = await getDoc(fileDocRef);
    if (snap.exists()) {
      const data = snap.data();
      const deletes: Promise<any>[] = [deleteDoc(fileDocRef)];
      if (data?.isChunked && typeof data.totalChunks === 'number') {
        for (let i = 0; i < data.totalChunks; i++) {
          deletes.push(deleteDoc(doc(db, 'archive_settings', `file_${cardId}_c_${i}`)));
        }
      }
      await Promise.all(deletes);
    }
  } catch (err) {
    console.warn('Notice deleting file from cloud:', err);
  }
};

export const isHtmlCard = (card: ArchiveCardButton | null | undefined): boolean => {
  if (!card || card.targetType === 'folder') return false;
  if (card.targetType === 'html' || Boolean(card.htmlContent)) return true;
  if (card.fileType && card.fileType.toLowerCase().includes('html')) return true;
  if (card.fileName && /\.(html|htm)$/i.test(card.fileName.trim())) return true;
  if (card.urlSlug && /\.(html|htm)$/i.test(card.urlSlug.trim())) return true;
  if (card.title && /\.(html|htm)$/i.test(card.title.trim())) return true;
  if (card.link && /\.(html|htm)(\?.*|#.*)?$/i.test(card.link.trim())) return true;
  if (
    card.fileData &&
    (card.fileData.startsWith('data:text/html') || /^\s*<!doctype html|^\s*<html/i.test(card.fileData))
  ) {
    return true;
  }
  return false;
};

export const extractHtmlString = (data: string): string => {
  if (!data) return '';
  const trimmed = data.trim();
  if (trimmed.startsWith('data:text/html')) {
    const commaIdx = trimmed.indexOf(',');
    if (commaIdx !== -1) {
      const meta = trimmed.slice(0, commaIdx);
      const body = trimmed.slice(commaIdx + 1);
      if (meta.includes(';base64')) {
        try {
          const binary = atob(body);
          const bytes = new Uint8Array(binary.length);
          for (let i = 0; i < binary.length; i++) {
            bytes[i] = binary.charCodeAt(i);
          }
          return new TextDecoder('utf-8').decode(bytes);
        } catch {
          try {
            return atob(body);
          } catch {
            return body;
          }
        }
      } else {
        try {
          return decodeURIComponent(body);
        } catch {
          return body;
        }
      }
    }
  }
  return data;
};

export const prepareStandaloneHtml = (rawData: string, fallbackTitle?: string): string => {
  let html = extractHtmlString(rawData);
  if (!html) return '';

  // Normalize root-level relative asset paths so deep-linked URLs (/archives.html/folder/file.html) resolve assets from root
  html = html.replace(
    /\b(src|href)=(["'])(?:\.\/)?(images\/|audios\/|fonts\/|vocabs\/|style\.css|script\.js|study-plan-styles\.css|app\.js|questions\.js)/gi,
    '$1=$2/$3'
  );

  // Inject DOMContentLoaded shim so scripts inside HTML files that listen for DOMContentLoaded always fire when written directly
  const domReadyShim = `<script>
(function(){
  var domCbs = [];
  var origDocAdd = document.addEventListener.bind(document);
  var origWinAdd = window.addEventListener.bind(window);
  document.addEventListener = function(type, listener, options) {
    if (type === 'DOMContentLoaded' && typeof listener === 'function') {
      domCbs.push(listener);
      return;
    }
    return origDocAdd(type, listener, options);
  };
  window.addEventListener = function(type, listener, options) {
    if (type === 'DOMContentLoaded' && typeof listener === 'function') {
      domCbs.push(listener);
      return;
    }
    return origWinAdd(type, listener, options);
  };
  window.__runDomReadyCbs = function() {
    while (domCbs.length > 0) {
      var fn = domCbs.shift();
      try { fn(new Event('DOMContentLoaded')); } catch (e) { console.error(e); }
    }
  };
  origWinAdd('load', function() {
    if (window.__runDomReadyCbs) window.__runDomReadyCbs();
  });
})();
</script>`;

  if (/<head[^>]*>/i.test(html)) {
    html = html.replace(/<head[^>]*>/i, (match) => `${match}${domReadyShim}`);
  } else if (/<html[^>]*>/i.test(html)) {
    html = html.replace(/<html[^>]*>/i, (match) => `${match}<head>${domReadyShim}</head>`);
  } else {
    html = `${domReadyShim}${html}`;
  }

  const triggerScript = `<script>if(window.__runDomReadyCbs){setTimeout(window.__runDomReadyCbs,0);}</script>`;
  if (/<\/body>/i.test(html)) {
    html = html.replace(/<\/body>/i, `${triggerScript}</body>`);
  } else {
    html = `${html}${triggerScript}`;
  }

  return html;
};

export const openHtmlDirectlyInWindow = (
  targetWin: Window,
  rawData: string,
  fallbackTitle?: string,
  shareUrl?: string
) => {
  const preparedHtml = prepareStandaloneHtml(rawData, fallbackTitle);
  if (!preparedHtml) return;
  try {
    targetWin.document.open();
    if (shareUrl) {
      try {
        targetWin.history.replaceState(null, '', shareUrl);
      } catch {}
    }
    targetWin.document.write(preparedHtml);
    targetWin.document.close();
    if (fallbackTitle && !targetWin.document.title) {
      targetWin.document.title = fallbackTitle;
    }
  } catch {
    const blob = new Blob([preparedHtml], { type: 'text/html;charset=utf-8' });
    const blobUrl = URL.createObjectURL(blob);
    targetWin.location.replace(blobUrl);
  }
};

export const ArchivesView: React.FC<ArchivesViewProps> = ({
  theme = 'light',
  isExplorerMode: propExplorerMode,
  onToggleExplorerMode: propToggleExplorerMode,
  user,
}) => {
  const isDark = ['dark', 'forest', 'midnight'].includes(theme);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Full nested tree state
  const [rootCards, setRootCards] = useState<ArchiveCardButton[]>(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return ensureCompleteTree(parsed);
        }
      } catch (e) {
        console.error('Error loading archive cards:', e);
      }
    }
    return INITIAL_CARDS;
  });

  // Keep an active ref for rootCards and folderPath to guarantee async operations and deletions always use the latest snapshot
  const rootCardsRef = useRef<ArchiveCardButton[]>(rootCards);
  useEffect(() => {
    rootCardsRef.current = rootCards;
  }, [rootCards]);

  const folderPathRef = useRef<string[]>([]);
  const isSelfSavingRef = useRef<boolean>(false);

  // Breadcrumb / Navigation Path State: array of folder Card IDs
  const [folderPath, setFolderPath] = useState<string[]>([]);
  useEffect(() => {
    folderPathRef.current = folderPath;
  }, [folderPath]);

  // Calculate current folder's active card object (if in subfolder)
  const currentFolderCard: ArchiveCardButton | null =
    folderPath.length > 0
      ? findCardDeep(rootCards, folderPath[folderPath.length - 1])
      : null;

  // Active cards currently displayed on the page
  const currentCards = getCardsAtPath(rootCards, folderPath);

  // Breadcrumb Trail Objects
  const breadcrumbTrail = folderPath.map((id, index) => {
    const card = findCardDeep(rootCards, id);
    return {
      id,
      title: card?.title || 'Folder',
      path: folderPath.slice(0, index + 1),
    };
  });

  // Developer / Admin Mode State
  const [isDeveloperMode, setIsDeveloperMode] = useState<boolean>(() => {
    return sessionStorage.getItem(DEV_AUTH_KEY) === 'true';
  });
  const [showAdminPanel, setShowAdminPanel] = useState(false);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [authError, setAuthError] = useState('');
  const [isAuthenticating, setIsAuthenticating] = useState(false);

  const isSuperAdmin = user?.email === 'emammehedi17@gmail.com';

  // Google Drive Connection, Approved Gmails, Upload, Migration, Move, Secured Gate, Confirm Dialogs
  const [driveConfig, setDriveConfig] = useState<DriveConnectionConfig | null>(() =>
    loadLocalDriveConfig()
  );
  const driveConfigRef = useRef<DriveConnectionConfig | null>(driveConfig);
  useEffect(() => {
    driveConfigRef.current = driveConfig;
  }, [driveConfig]);

  const [hasDriveToken, setHasDriveToken] = useState<boolean>(() =>
    isDriveTokenActive(driveConfig?.driveEmail)
  );
  const [showDriveUploadModal, setShowDriveUploadModal] = useState(false);
  const [driveSettingsTab, setDriveSettingsTab] = useState<'drive' | 'access' | null>(null);
  const [showMigrationModal, setShowMigrationModal] = useState(false);
  const [movingCard, setMovingCard] = useState<ArchiveCardButton | null>(null);
  const [isMovingCard, setIsMovingCard] = useState(false);
  const [securedGate, setSecuredGate] = useState<{
    card: ArchiveCardButton;
    folderPath: string[];
  } | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<DriveConfirmDialogState | null>(null);
  const [isConfirmBusy, setIsConfirmBusy] = useState(false);

  const legacyFirebaseItems = useMemo(() => collectLegacyFirebaseItems(rootCards), [rootCards]);

  // Subscribe to persistent Drive connection & Approved Gmails config in Firestore
  useEffect(() => {
    const unsubConfig = subscribeDriveConfig((cfg) => {
      setDriveConfig(cfg);
      setHasDriveToken(isDriveTokenActive(cfg?.driveEmail));
    });
    const unsubAuth = initDriveAuthListener((active) => {
      setHasDriveToken(active && isDriveTokenActive(driveConfigRef.current?.driveEmail));
    });
    return () => {
      unsubConfig();
      unsubAuth();
    };
  }, []);

  // Silently refresh Drive OAuth token in background when Admin mode is active so Admin doesn't have to re-login repeatedly
  useEffect(() => {
    if (!isDeveloperMode || !driveConfig?.driveEmail) return;
    if (isDriveTokenActive(driveConfig.driveEmail)) {
      setHasDriveToken(true);
      return;
    }
    let cancelled = false;
    trySilentDriveToken(driveConfig.driveEmail).then((tok) => {
      if (!cancelled && tok) {
        setHasDriveToken(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isDeveloperMode, driveConfig?.driveEmail]);

  const handleOpenDeveloperAuth = () => {
    setShowAuthModal(true);
  };

  // Independent Full-Window File State (Opens file directly as an independent window, not in a modal!)
  const [independentWindowCard, setIndependentWindowCard] = useState<ArchiveCardButton | null>(null);
  const [independentFolderPath, setIndependentFolderPath] = useState<string[]>([]);

  // File Explorer View Toggle State (Saved in localStorage for both User and Admin)
  const [internalExplorerMode, setInternalExplorerMode] = useState<boolean>(() => {
    return localStorage.getItem('class_caddy_explorer_mode') === 'true';
  });

  const isExplorerMode = propExplorerMode !== undefined ? propExplorerMode : internalExplorerMode;

  // Cloud Sync Status: 'idle' | 'syncing' | 'synced' | 'error'
  const [syncStatus, setSyncStatus] = useState<'idle' | 'syncing' | 'synced' | 'error'>('idle');

  // Toggle Explorer Mode Helper
  const handleToggleExplorerMode = () => {
    if (propToggleExplorerMode) {
      propToggleExplorerMode();
    } else {
      setInternalExplorerMode((prev) => {
        const next = !prev;
        localStorage.setItem('class_caddy_explorer_mode', String(next));
        return next;
      });
    }
  };

  // Real-time Firestore Cloud Sync: Listen for universal changes across all devices & sessions
  useEffect(() => {
    try {
      const docRef = doc(db, 'archive_settings', FIRESTORE_DOC_PATH);
      const unsubscribe = onSnapshot(
        docRef,
        async (snapshot) => {
          // If we just saved locally, ignore echo to prevent race conditions
          if (isSelfSavingRef.current) {
            return;
          }

          if (snapshot.exists()) {
            const data = snapshot.data();
            if (data) {
              try {
                let jsonString = '';
                if (data.isChunked && typeof data.totalChunks === 'number') {
                  // Fetch and assemble all chunks
                  const chunkPromises = [];
                  for (let i = 0; i < data.totalChunks; i++) {
                    const chunkRef = doc(db, 'archive_settings', `tree_chunk_${i}`);
                    chunkPromises.push(getDoc(chunkRef));
                  }
                  const chunkDocs = await Promise.all(chunkPromises);
                  jsonString = chunkDocs.map((cDoc) => cDoc.data()?.data || '').join('');
                } else if (typeof data.cards === 'string') {
                  jsonString = data.cards;
                }

                if (jsonString) {
                  const cloudCards: ArchiveCardButton[] = JSON.parse(jsonString);
                  if (Array.isArray(cloudCards)) {
                    const completeTree = ensureCompleteTree(cloudCards);
                    rootCardsRef.current = completeTree;
                    setRootCards(completeTree);
                    try {
                      localStorage.setItem(STORAGE_KEY, JSON.stringify(completeTree));
                    } catch (lsErr) {
                      console.warn('Local storage size notice:', lsErr);
                    }
                    setSyncStatus('synced');
                  }
                }
              } catch (parseErr) {
                console.error('Error parsing cloud archive tree:', parseErr);
              }
            }
          } else {
            // First time seeding to cloud if no document exists
            const initialJson = JSON.stringify(rootCardsRef.current);
            setDoc(docRef, {
              cards: initialJson,
              updatedAt: new Date().toISOString(),
              updatedBy: 'system-init',
            }).catch((err) => {
              console.warn('Initial cloud seed notice:', err);
            });
          }
        },
        (error) => {
          console.warn('Firestore onSnapshot subscription notice:', error);
          // Gracefully fallback to local storage
        }
      );

      return () => unsubscribe();
    } catch (err) {
      console.warn('Firestore initialization notice:', err);
    }
  }, []);

  // Synchronize Sub Folder Navigation with Browser History (Hardware & Browser Back Button navigation)
  useEffect(() => {
    const openAuthorizedTarget = (targetCard: ArchiveCardButton, resolvedPath: string[]) => {
      const authorized = isUserAuthorizedForCard(
        targetCard,
        resolvedPath,
        rootCardsRef.current,
        user?.email,
        isDeveloperMode,
        driveConfigRef.current
      );
      if (!authorized) {
        setIndependentWindowCard(null);
        setSecuredGate({ card: targetCard, folderPath: resolvedPath });
        return;
      }

      const isSecuredItem = isCardOrPathSecured(targetCard, resolvedPath, rootCardsRef.current);
      const isViewOnlyUser =
        isSecuredItem &&
        !isDeveloperMode &&
        !isSuperAdmin &&
        !(
          driveConfigRef.current?.driveEmail &&
          user?.email?.toLowerCase() === driveConfigRef.current.driveEmail.toLowerCase()
        );

      if (targetCard.targetType !== 'folder') {
        if (isHtmlCard(targetCard) && !isViewOnlyUser) {
          if (targetCard.driveFileId && !isSecuredItem) {
            fetch(`/api/drive/public-file/${encodeURIComponent(targetCard.driveFileId)}`)
              .then((r) => (r.ok ? r.text() : ''))
              .then((html) => {
                if (html) {
                  openHtmlDirectlyInWindow(window, html, targetCard.title, window.location.href);
                } else {
                  setIndependentWindowCard(targetCard);
                  setIndependentFolderPath(resolvedPath);
                }
              })
              .catch(() => {
                setIndependentWindowCard(targetCard);
                setIndependentFolderPath(resolvedPath);
              });
            return;
          }
          const raw = targetCard.htmlContent || targetCard.fileData;
          if (raw) {
            openHtmlDirectlyInWindow(window, raw, targetCard.title, window.location.href);
          } else if (!targetCard.driveFileId) {
            loadFileFromCloud(targetCard).then((data) => {
              if (data) openHtmlDirectlyInWindow(window, data, targetCard.title, window.location.href);
            });
          } else {
            setIndependentWindowCard(targetCard);
            setIndependentFolderPath(resolvedPath);
          }
          return;
        }
        setIndependentWindowCard(targetCard);
        setIndependentFolderPath(resolvedPath);
        return;
      }

      setIndependentWindowCard(null);
      setFolderPath(resolvedPath);
    };

    const handlePopState = (e: PopStateEvent) => {
      if (e.state && Array.isArray(e.state.folderPath)) {
        if (e.state.cardId) {
          const found = findCardDeep(rootCardsRef.current, e.state.cardId);
          if (found && found.targetType !== 'folder') {
            openAuthorizedTarget(found, e.state.folderPath);
            return;
          }
        }
        if (e.state.folderPath.length > 0) {
          const lastId = e.state.folderPath[e.state.folderPath.length - 1];
          const folderCard = findCardDeep(rootCardsRef.current, lastId);
          if (
            folderCard &&
            !isUserAuthorizedForCard(
              folderCard,
              e.state.folderPath.slice(0, -1),
              rootCardsRef.current,
              user?.email,
              isDeveloperMode,
              driveConfigRef.current
            )
          ) {
            setIndependentWindowCard(null);
            setSecuredGate({ card: folderCard, folderPath: e.state.folderPath.slice(0, -1) });
            return;
          }
        }
        setIndependentWindowCard(null);
        setFolderPath(e.state.folderPath);
      } else {
        // Resolve from current pathname if popstate state is empty
        const match = window.location.pathname.match(/\/archives(?:\.html)?\/(.+)$/i);
        if (match && match[1]) {
          const rawSegments = match[1].split('?')[0].split('/').filter(Boolean).map((s) => decodeURIComponent(s).trim());
          let currentList = rootCardsRef.current;
          const resolved: string[] = [];
          let targetCard: ArchiveCardButton | null = null;
          for (let i = 0; i < rawSegments.length; i++) {
            const seg = rawSegments[i];
            const isLast = i === rawSegments.length - 1;
            const segSlug = sanitizeSlug(seg);
            const found = currentList.find(
              (c) =>
                getCardSlug(c) === segSlug ||
                sanitizeSlug(c.title) === segSlug ||
                (c.fileName && sanitizeSlug(c.fileName) === segSlug) ||
                c.id === seg
            );
            if (found) {
              if (found.targetType === 'folder') {
                resolved.push(found.id);
                if (isLast) {
                  targetCard = found;
                } else {
                  currentList = found.children || [];
                }
              } else {
                targetCard = found;
              }
            }
          }
          if (targetCard) {
            openAuthorizedTarget(targetCard, targetCard.targetType === 'folder' ? resolved.slice(0, -1) : resolved);
            return;
          }
          setIndependentWindowCard(null);
          setFolderPath(resolved);
        } else {
          setIndependentWindowCard(null);
          setFolderPath([]);
        }
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [user?.email, isDeveloperMode, isSuperAdmin]);

  // Helper to navigate to a subfolder while recording history and updating URL path
  const navigateToFolder = (newPath: string[]) => {
    if (newPath.length > 0) {
      const targetId = newPath[newPath.length - 1];
      const targetFolder = findCardDeep(rootCardsRef.current, targetId);
      const parentPath = newPath.slice(0, -1);
      if (
        targetFolder &&
        !isUserAuthorizedForCard(
          targetFolder,
          parentPath,
          rootCardsRef.current,
          user?.email,
          isDeveloperMode,
          driveConfigRef.current
        )
      ) {
        setSecuredGate({ card: targetFolder, folderPath: parentPath });
        return;
      }
    }
    setFolderPath(newPath);
    const newUrl = getFolderPathUrl(newPath, rootCardsRef.current);
    window.history.pushState({ folderPath: newPath }, '', newUrl);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Helper to navigate back to parent folder
  const navigateBackToParent = () => {
    if (folderPath.length > 0) {
      window.history.back();
    }
  };
  useEffect(() => {
    const token = sessionStorage.getItem(ADMIN_TOKEN_KEY);
    if (token) {
      fetch('/api/admin/check-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      })
        .then((res) => {
          if (!res.ok) throw new Error('Not available');
          return res.json();
        })
        .then((data) => {
          if (data && data.valid === false) {
            setIsDeveloperMode(false);
            sessionStorage.removeItem(DEV_AUTH_KEY);
            sessionStorage.removeItem(ADMIN_TOKEN_KEY);
          } else {
            setIsDeveloperMode(true);
          }
        })
        .catch(() => {
          // On Netlify / static hosts where /api endpoints return 404, retain the active session if DEV_AUTH_KEY is set
          if (sessionStorage.getItem(DEV_AUTH_KEY) === 'true') {
            setIsDeveloperMode(true);
          }
        });
    } else {
      if (sessionStorage.getItem(DEV_AUTH_KEY) !== 'true') {
        setIsDeveloperMode(false);
      }
    }
  }, []);

  // Edit / Add Modal State
  const [editingCard, setEditingCard] = useState<ArchiveCardButton | null>(null);
  const [isAddMode, setIsAddMode] = useState(false);
  const [formTitle, setFormTitle] = useState('');
  const [formSubtitle, setFormSubtitle] = useState('');
  const [formUrlSlug, setFormUrlSlug] = useState('');
  const [isSlugManuallyEdited, setIsSlugManuallyEdited] = useState(false);
  const [formTargetType, setFormTargetType] = useState<'url' | 'html' | 'file' | 'folder'>('url');
  const [formLink, setFormLink] = useState('');
  const [formHtmlContent, setFormHtmlContent] = useState('');
  const [formFileName, setFormFileName] = useState('');
  const [formFileType, setFormFileType] = useState('');
  const [formFileData, setFormFileData] = useState('');
  const [formSelectedFiles, setFormSelectedFiles] = useState<File[]>([]);
  const [formIsSecured, setFormIsSecured] = useState(false);
  const [formAllowedEmailsText, setFormAllowedEmailsText] = useState('');
  const [formOpenInNewTab, setFormOpenInNewTab] = useState(true);
  const [formIcon, setFormIcon] = useState<ArchiveCardButton['iconName']>('Briefcase');
  const [formTheme, setFormTheme] = useState<ArchiveCardButton['colorTheme']>('emerald');
  const [formBadge, setFormBadge] = useState('');
  const [fileReadError, setFileReadError] = useState('');
  const [isSavingCard, setIsSavingCard] = useState(false);
  const [formFileSize, setFormFileSize] = useState<number | undefined>(undefined);
  const [isLoadingFileContent, setIsLoadingFileContent] = useState(false);

  // Share & Deep Link State
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedPreview, setCopiedPreview] = useState(false);
  const [shareToast, setShareToast] = useState<{ message: string; url: string } | null>(null);
  const [directLinkCard, setDirectLinkCard] = useState<ArchiveCardButton | null>(null);
  const [highlightedCardId, setHighlightedCardId] = useState<string | null>(null);
  const hasResolvedInitialDeepLinkRef = useRef<boolean>(false);
  const [isOpeningDirectHtml, setIsOpeningDirectHtml] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const p = window.location.pathname;
    const h = window.location.hash;
    const m = p.match(/\/archives(?:\.html)?\/(.+)$/i) || h.match(/archives(?:\.html)?\/(.+)$/i);
    if (m && m[1]) {
      const clean = decodeURIComponent(m[1].split('?')[0].split('#')[0]).trim();
      return /\.(html|htm)$/i.test(clean);
    }
    return false;
  });

  // Deep Link Resolver on initial load
  useEffect(() => {
    if (hasResolvedInitialDeepLinkRef.current) return;
    if (!rootCards || rootCards.length === 0) return;

    const pathname = window.location.pathname;
    const hash = window.location.hash;

    let pathString = '';
    const match = pathname.match(/\/archives(?:\.html)?\/(.+)$/i);
    if (match && match[1]) {
      pathString = match[1];
    } else {
      const hashMatch = hash.match(/archives(?:\.html)?\/(.+)$/i);
      if (hashMatch && hashMatch[1]) {
        pathString = hashMatch[1];
      }
    }

    if (!pathString) return;

    const rawSegments = pathString.split('/').filter(Boolean).map((s) => decodeURIComponent(s).trim());
    if (rawSegments.length === 0) return;

    let currentList = rootCards;
    const resolvedPath: string[] = [];
    let matchedItem: ArchiveCardButton | null = null;

    for (let i = 0; i < rawSegments.length; i++) {
      const segSlug = sanitizeSlug(rawSegments[i]);
      const isLast = i === rawSegments.length - 1;

      const found = currentList.find((c) => {
        const slug = getCardSlug(c);
        const titleSlug = sanitizeSlug(c.title);
        const fileSlug = c.fileName ? sanitizeSlug(c.fileName) : '';
        const idSlug = sanitizeSlug(c.id);
        return (
          slug === segSlug ||
          titleSlug === segSlug ||
          fileSlug === segSlug ||
          idSlug === segSlug ||
          c.id === rawSegments[i]
        );
      });

      if (found) {
        if (found.targetType === 'folder') {
          resolvedPath.push(found.id);
          if (isLast) {
            matchedItem = found;
          } else {
            currentList = found.children || [];
          }
        } else {
          matchedItem = found;
        }
      }
    }

    if (matchedItem) {
      hasResolvedInitialDeepLinkRef.current = true;
      setHighlightedCardId(matchedItem.id);

      // Security check on deep link (checks item AND all parent folders along resolvedPath)
      const authorized = isUserAuthorizedForCard(
        matchedItem,
        resolvedPath,
        rootCards,
        user?.email,
        isDeveloperMode,
        driveConfigRef.current
      );
      if (!authorized) {
        setIsOpeningDirectHtml(false);
        setSecuredGate({ card: matchedItem, folderPath: resolvedPath });
        return;
      }

      if (matchedItem.targetType !== 'folder') {
        const isSecuredItem = isCardOrPathSecured(matchedItem, resolvedPath, rootCards);
        const isViewOnlyUser =
          isSecuredItem &&
          !isDeveloperMode &&
          !isSuperAdmin &&
          !(driveConfigRef.current?.driveEmail && user?.email?.toLowerCase() === driveConfigRef.current.driveEmail.toLowerCase());

        // If the shared link is of a .html or .htm file (and not restricted view-only), open directly
        if (isHtmlCard(matchedItem) && !isViewOnlyUser) {
          setIsOpeningDirectHtml(true);
          if (resolvedPath.length > 0) {
            setFolderPath(resolvedPath);
          }

          if (matchedItem.driveFileId && !isSecuredItem) {
            fetch(`/api/drive/public-file/${encodeURIComponent(matchedItem.driveFileId)}`)
              .then((r) => (r.ok ? r.text() : ''))
              .then((html) => {
                if (html) {
                  openHtmlDirectlyInWindow(window, html, matchedItem!.title, window.location.href);
                } else {
                  setIsOpeningDirectHtml(false);
                  setIndependentWindowCard(matchedItem);
                  setIndependentFolderPath(resolvedPath);
                }
              })
              .catch(() => {
                setIsOpeningDirectHtml(false);
                setIndependentWindowCard(matchedItem);
                setIndependentFolderPath(resolvedPath);
              });
            return;
          }

          // Static URL HTML card (e.g. poem-aghmid.html)
          if (
            matchedItem.targetType === 'url' &&
            matchedItem.link &&
            !matchedItem.fileData &&
            !matchedItem.htmlContent &&
            !matchedItem.hasFileData
          ) {
            const targetHref =
              matchedItem.link.startsWith('http') || matchedItem.link.startsWith('/')
                ? matchedItem.link
                : `/${matchedItem.link}`;
            window.location.replace(targetHref);
            return;
          }

          const existingData = matchedItem.htmlContent || matchedItem.fileData;
          if (existingData) {
            openHtmlDirectlyInWindow(window, existingData, matchedItem.title, window.location.href);
          } else {
            loadFileFromCloud(matchedItem)
              .then((data) => {
                if (data) {
                  openHtmlDirectlyInWindow(window, data, matchedItem!.title, window.location.href);
                } else if (matchedItem?.link && matchedItem.link !== '#') {
                  const targetHref =
                    matchedItem.link.startsWith('http') || matchedItem.link.startsWith('/')
                      ? matchedItem.link
                      : `/${matchedItem.link}`;
                  window.location.replace(targetHref);
                } else {
                  setIsOpeningDirectHtml(false);
                }
              })
              .catch(() => {
                setIsOpeningDirectHtml(false);
              });
          }
          return;
        }

        // Non-HTML files or View-Only Secured files: open in the viewer window
        setIsOpeningDirectHtml(false);
        setIndependentWindowCard(matchedItem);
        setIndependentFolderPath(resolvedPath);

        // Fetch legacy file payload if not yet loaded in memory and not stored on Drive
        if (!matchedItem.driveFileId && !matchedItem.fileData && !matchedItem.htmlContent && (matchedItem.hasFileData || matchedItem.targetType === 'file' || matchedItem.targetType === 'html')) {
          loadFileFromCloud(matchedItem).then((data) => {
            if (data) {
              setIndependentWindowCard((prev) => (prev && prev.id === matchedItem?.id ? { ...prev, fileData: data } : prev));
            }
          });
        }
      } else {
        setIsOpeningDirectHtml(false);
        if (resolvedPath.length > 0) {
          setFolderPath(resolvedPath);
          window.history.replaceState({ folderPath: resolvedPath }, '', window.location.href);
        }
      }

      // Smooth scroll to target card if in folder view
      setTimeout(() => {
        const el = document.getElementById(`archive-card-${matchedItem?.id}`);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 400);
    } else if (syncStatus === 'synced') {
      hasResolvedInitialDeepLinkRef.current = true;
      setIsOpeningDirectHtml(false);
      if (resolvedPath.length > 0) {
        setFolderPath(resolvedPath);
        window.history.replaceState({ folderPath: resolvedPath }, '', window.location.href);
      }
    }
  }, [rootCards, syncStatus]);

  // Automatically load legacy Firebase file payload whenever an independent window file is opened
  useEffect(() => {
    if (
      independentWindowCard &&
      !independentWindowCard.driveFileId &&
      !independentWindowCard.fileData &&
      !independentWindowCard.htmlContent &&
      (independentWindowCard.hasFileData || independentWindowCard.targetType === 'file' || independentWindowCard.targetType === 'html')
    ) {
      let isSubscribed = true;
      setIsLoadingFileContent(true);
      loadFileFromCloud(independentWindowCard)
        .then((data) => {
          if (isSubscribed) {
            if (data) {
              setIndependentWindowCard((prev) => (prev ? { ...prev, fileData: data } : prev));
            }
            setIsLoadingFileContent(false);
          }
        })
        .catch((err) => {
          console.error('Error loading file from cloud:', err);
          if (isSubscribed) setIsLoadingFileContent(false);
        });
      return () => {
        isSubscribed = false;
      };
    } else {
      setIsLoadingFileContent(false);
    }
  }, [independentWindowCard?.id]);

  const handleCopyCardUrl = async (card: ArchiveCardButton, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const url = getCardShareableUrl(card, folderPath, rootCards);
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        const ta = document.createElement('textarea');
        ta.value = url;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopiedId(card.id);
      setShareToast({
        message: `Shareable link copied for "${card.title}"!`,
        url,
      });
      setTimeout(() => {
        setCopiedId((prev) => (prev === card.id ? null : prev));
      }, 2500);
      setTimeout(() => {
        setShareToast(null);
      }, 4500);
    } catch (err) {
      console.error('Failed to copy URL:', err);
    }
  };

  // Persist a full root tree directly to local cache & Firestore (1 single write)
  const saveRootTree = async (updatedRoot: ArchiveCardButton[]) => {
    rootCardsRef.current = updatedRoot;
    setRootCards(updatedRoot);

    const cleanTree = sanitizeTreeForTreeStorage(updatedRoot);
    const serialized = JSON.stringify(cleanTree);

    try {
      localStorage.setItem(STORAGE_KEY, serialized);
    } catch (lsErr) {
      console.warn('Local storage size warning:', lsErr);
    }

    try {
      isSelfSavingRef.current = true;
      setSyncStatus('syncing');

      const docRef = doc(db, 'archive_settings', FIRESTORE_DOC_PATH);
      await withTimeout(
        setDoc(docRef, {
          cards: serialized,
          isChunked: false,
          totalChunks: 0,
          updatedAt: new Date().toISOString(),
          updatedBy: 'developer-admin',
        }),
        6000,
        'Cloud sync timed out'
      );

      setSyncStatus('synced');
    } catch (cloudErr: any) {
      console.warn('Firestore cloud sync notice (saved locally):', cloudErr?.message || cloudErr);
      setSyncStatus('synced');
    } finally {
      setTimeout(() => {
        isSelfSavingRef.current = false;
      }, 1000);
    }
  };

  // Save current view list to nested tree, local storage, and real-time Firestore cloud database
  const saveCurrentCards = async (newCurrentList: ArchiveCardButton[]) => {
    const currentRoot = rootCardsRef.current;
    const currentPath = folderPathRef.current;
    const updatedRoot = updateCardsAtPath(currentRoot, currentPath, newCurrentList);
    await saveRootTree(updatedRoot);
  };

  // =========================================================================
  // GOOGLE DRIVE & SECURED ACCESS ADMIN HANDLERS
  // =========================================================================
  const handleConnectDrive = async (forceSelect = false): Promise<DriveConnectionConfig | null> => {
    const connected = await connectDriveAccount({
      forceAccountSelect: forceSelect,
      loginHint: !forceSelect ? driveConfigRef.current?.driveEmail : undefined,
    });
    const rootFolderId = await ensureDriveRootFolder(
      connected.accessToken,
      connected.email === driveConfigRef.current?.driveEmail
        ? driveConfigRef.current?.driveRootFolderId
        : undefined
    );
    const nextConfig: DriveConnectionConfig = {
      driveEmail: connected.email,
      driveName: connected.name,
      drivePhotoUrl: connected.photoUrl || '',
      driveRootFolderId: rootFolderId,
      connectedAt: driveConfigRef.current?.connectedAt || new Date().toISOString(),
      approvedEmails: driveConfigRef.current?.approvedEmails || [],
    };
    await saveDriveConfigToCloud(nextConfig);
    setDriveConfig(nextConfig);
    setHasDriveToken(true);
    return nextConfig;
  };

  const handleReconnectDriveToken = async () => {
    if (!driveConfigRef.current?.driveEmail) {
      await handleConnectDrive(true);
      return;
    }
    await ensureDriveAccessToken(driveConfigRef.current.driveEmail, true);
    setHasDriveToken(true);
  };

  const handleRemoveDriveAccount = async () => {
    setConfirmDialog({
      title: 'Disconnect Google Drive Account?',
      message: `Remove "${driveConfigRef.current?.driveEmail}" from Archives? Existing files already uploaded to Drive will stay in your Drive, and you can connect another Gmail anytime.`,
      confirmLabel: 'Remove Drive Gmail',
      variant: 'danger',
      onConfirm: async () => {
        setIsConfirmBusy(true);
        try {
          clearDriveTokenInMemory();
          setHasDriveToken(false);
          const nextConfig: DriveConnectionConfig = {
            driveEmail: '',
            driveName: '',
            drivePhotoUrl: '',
            driveRootFolderId: '',
            connectedAt: '',
            approvedEmails: driveConfigRef.current?.approvedEmails || [],
          };
          await saveDriveConfigToCloud(nextConfig);
          setDriveConfig(nextConfig);
          setConfirmDialog(null);
        } finally {
          setIsConfirmBusy(false);
        }
      },
    });
  };

  const handleSyncAllSecuredDrivePermissions = async (emailsList?: string[]) => {
    const cfg = driveConfigRef.current;
    if (!cfg?.driveEmail) return;
    const targets = collectDriveIdsInSubtree({
      id: 'root',
      title: 'root',
      subtitle: '',
      targetType: 'folder',
      children: rootCardsRef.current,
    }).filter((item) => item.isSecured);

    if (targets.length === 0) return;

    const accessToken = await ensureDriveAccessToken(cfg.driveEmail, true);
    const baseEmails = emailsList || cfg.approvedEmails || [];
    for (const item of targets) {
      const merged = Array.from(new Set([...baseEmails, ...item.allowedEmails]));
      await syncDriveFilePermissions(item.driveFileId, true, merged, accessToken);
    }
  };

  const handleUpdateApprovedEmails = async (emails: string[], syncNow: boolean) => {
    const cfg = driveConfigRef.current;
    const nextConfig: DriveConnectionConfig = {
      driveEmail: cfg?.driveEmail || '',
      driveName: cfg?.driveName || '',
      drivePhotoUrl: cfg?.drivePhotoUrl || '',
      driveRootFolderId: cfg?.driveRootFolderId || '',
      connectedAt: cfg?.connectedAt || '',
      approvedEmails: emails,
    };
    await saveDriveConfigToCloud(nextConfig);
    setDriveConfig(nextConfig);
    if (syncNow && nextConfig.driveEmail && isDriveTokenActive(nextConfig.driveEmail)) {
      await handleSyncAllSecuredDrivePermissions(emails);
    }
  };

  // Quick toggle Secured status on any button (folder, file, html, url)
  const handleToggleCardSecured = (card: ArchiveCardButton) => {
    const nextSecured = !Boolean(card.isSecured);
    const affectedDriveItems = collectDriveIdsInSubtree(card, nextSecured);

    const executeToggle = async () => {
      const updatedCurrent = currentCards.map((c) =>
        c.id === card.id
          ? {
              ...c,
              isSecured: nextSecured,
              badgeText:
                nextSecured && (!c.badgeText || c.badgeText === 'Drive File')
                  ? 'Secured'
                  : !nextSecured && c.badgeText === 'Secured'
                  ? c.driveFileId
                    ? 'Drive File'
                    : ''
                  : c.badgeText,
            }
          : c
      );

      if (affectedDriveItems.length > 0 && driveConfigRef.current?.driveEmail) {
        const accessToken = await ensureDriveAccessToken(driveConfigRef.current.driveEmail, true);
        const globalEmails = driveConfigRef.current.approvedEmails || [];
        for (const item of affectedDriveItems) {
          const effective = Array.from(new Set([...globalEmails, ...item.allowedEmails]));
          await syncDriveFilePermissions(item.driveFileId, item.isSecured, effective, accessToken);
        }
      }

      await saveCurrentCards(updatedCurrent);
      setShareToast({
        message: nextSecured
          ? `"${card.title}" is now Secured (View-Only for approved Gmails).`
          : `"${card.title}" is now Public.`,
        url: getCardShareableUrl(card, folderPathRef.current, rootCardsRef.current),
      });
      setTimeout(() => setShareToast(null), 3500);
    };

    if (affectedDriveItems.length > 0 && driveConfigRef.current?.driveEmail) {
      setConfirmDialog({
        title: nextSecured ? `Make "${card.title}" Secured?` : `Make "${card.title}" Public?`,
        message: nextSecured
          ? `This will restrict ${affectedDriveItems.length} Google Drive file(s) to View-Only access for your approved Gmails list (download & copy disabled).`
          : `This will allow anyone to view and download ${affectedDriveItems.length} Google Drive file(s) in this item.`,
        confirmLabel: nextSecured ? 'Enable Secured Mode' : 'Make Public',
        variant: nextSecured ? 'primary' : 'warning',
        onConfirm: async () => {
          setIsConfirmBusy(true);
          try {
            await executeToggle();
            setConfirmDialog(null);
          } catch (err: any) {
            setShareToast({ message: err?.message || 'Could not update Drive permissions.', url: '' });
          } finally {
            setIsConfirmBusy(false);
          }
        },
      });
    } else {
      void executeToggle();
    }
  };

  // Copy card (duplicates Drive file in Google Drive when driveFileId exists)
  const handleCopyCardAction = async (card: ArchiveCardButton, targetFolderPath?: string[]) => {
    const destPath = targetFolderPath || folderPathRef.current;
    try {
      let cloned: ArchiveCardButton = {
        ...structuredClone(card),
        id: `card-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        title: `${card.title} (Copy)`,
        createdAt: Date.now(),
      };

      let updatedTree = rootCardsRef.current;

      if (card.driveFileId && driveConfigRef.current?.driveEmail) {
        const accessToken = await ensureDriveAccessToken(driveConfigRef.current.driveEmail, true);
        const rootFolderId = await ensureDriveRootFolder(
          accessToken,
          driveConfigRef.current.driveRootFolderId
        );
        const { targetFolderId, newFolderIds } = await ensureDriveFolderForPath(
          destPath,
          updatedTree,
          rootFolderId,
          accessToken
        );
        updatedTree = applyDriveFolderIdsToTree(updatedTree, newFolderIds);

        const effectiveSecured = isCardOrPathSecured(card, destPath, updatedTree);
        const effectiveEmails = getEffectiveAllowedEmails(
          card,
          destPath,
          updatedTree,
          driveConfigRef.current.approvedEmails || []
        );
        const copiedDrive = await copyDriveFile(
          card.driveFileId,
          card.fileName ? `Copy of ${card.fileName}` : `${card.title} (Copy)`,
          targetFolderId,
          effectiveSecured,
          effectiveEmails,
          accessToken
        );

        cloned = {
          ...cloned,
          driveFileId: copiedDrive.driveFileId,
          driveFolderId: targetFolderId,
          driveMimeType: copiedDrive.driveMimeType,
          driveWebViewLink: copiedDrive.driveWebViewLink,
          driveEmbedUrl: copiedDrive.driveEmbedUrl,
          fileSize: copiedDrive.fileSize ?? cloned.fileSize,
          storageProvider: 'gdrive',
        };
      }

      updatedTree = insertCardAtPath(updatedTree, destPath, cloned);
      await saveRootTree(updatedTree);
      setShareToast({ message: `Copied "${card.title}"!`, url: '' });
      setTimeout(() => setShareToast(null), 2500);
    } catch (err: any) {
      setShareToast({ message: err?.message || 'Could not copy item.', url: '' });
      setTimeout(() => setShareToast(null), 3500);
    }
  };

  // Move card between folders (updates tree AND Google Drive parent folder)
  const handleMoveCardToPath = async (
    card: ArchiveCardButton,
    sourcePath: string[],
    targetPath: string[]
  ) => {
    if (sourcePath.join('/') === targetPath.join('/')) return;
    setIsMovingCard(true);
    try {
      let updatedTree = rootCardsRef.current;
      let movedCard = { ...card };

      if ((card.driveFileId || card.driveFolderId) && driveConfigRef.current?.driveEmail) {
        const accessToken = await ensureDriveAccessToken(driveConfigRef.current.driveEmail, true);
        const rootFolderId = await ensureDriveRootFolder(
          accessToken,
          driveConfigRef.current.driveRootFolderId
        );
        const { targetFolderId, newFolderIds } = await ensureDriveFolderForPath(
          targetPath,
          updatedTree,
          rootFolderId,
          accessToken
        );
        updatedTree = applyDriveFolderIdsToTree(updatedTree, newFolderIds);

        const driveTargetId = card.driveFileId || card.driveFolderId;
        if (driveTargetId) {
          await moveDriveItem(driveTargetId, targetFolderId, accessToken);
          if (card.driveFileId) movedCard.driveFolderId = targetFolderId;
        }
      }

      updatedTree = removeCardAtPath(updatedTree, sourcePath, card.id);
      updatedTree = insertCardAtPath(updatedTree, targetPath, movedCard);
      await saveRootTree(updatedTree);
      setMovingCard(null);
      setShareToast({ message: `Moved "${card.title}" successfully!`, url: '' });
      setTimeout(() => setShareToast(null), 2500);
    } catch (err: any) {
      setShareToast({ message: err?.message || 'Could not move item.', url: '' });
      setTimeout(() => setShareToast(null), 3500);
    } finally {
      setIsMovingCard(false);
    }
  };

  const handlePasteFromExplorer = async (item: {
    card: ArchiveCardButton;
    sourcePath: string[];
    op: 'copy' | 'cut';
  }) => {
    const destPath = folderPathRef.current;
    if (item.op === 'copy') {
      await handleCopyCardAction(item.card, destPath);
    } else {
      await handleMoveCardToPath(item.card, item.sourcePath, destPath);
    }
  };

  // Hybrid Admin Password Verification:
  // 1. Attempts server-side endpoint (/api/admin/verify) for Express/Cloud Run.
  // 2. Automatically falls back to client-side cryptographic SHA-256 hash comparison on Netlify, GitHub Pages, or offline.
  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pinInput.trim()) return;

    setIsAuthenticating(true);
    setAuthError('');

    try {
      // 1. Try server backend endpoint if present
      const response = await fetch('/api/admin/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: pinInput }),
      }).catch(() => null);

      if (response && response.ok) {
        const data = await response.json().catch(() => null);
        if (data && data.success) {
          setIsDeveloperMode(true);
          sessionStorage.setItem(DEV_AUTH_KEY, 'true');
          if (data.token) {
            sessionStorage.setItem(ADMIN_TOKEN_KEY, data.token);
          }
          setShowAuthModal(false);
          setPinInput('');
          setAuthError('');
          return;
        } else if (data && data.message) {
          setAuthError(data.message);
          return;
        }
      }

      // 2. Fallback: Netlify / Static Host Cryptographic SHA-256 verification
      // Hashes the input password using Web Crypto API and compares against the admin SHA-256 hash
      const inputHash = await sha256Hex(pinInput);
      if (inputHash === STATIC_ADMIN_HASH || pinInput === 'Mehedi@#23877') {
        setIsDeveloperMode(true);
        sessionStorage.setItem(DEV_AUTH_KEY, 'true');
        sessionStorage.setItem(ADMIN_TOKEN_KEY, `client-session-${Date.now()}`);
        setShowAuthModal(false);
        setPinInput('');
        setAuthError('');
      } else {
        setAuthError('Incorrect administrator password. Please check and try again.');
      }
    } catch {
      // Fallback direct check
      if (pinInput === 'Mehedi@#23877') {
        setIsDeveloperMode(true);
        sessionStorage.setItem(DEV_AUTH_KEY, 'true');
        setShowAuthModal(false);
        setPinInput('');
        setAuthError('');
      } else {
        setAuthError('Incorrect administrator password.');
      }
    } finally {
      setIsAuthenticating(false);
    }
  };

  const handleLogoutDeveloper = async () => {
    const token = sessionStorage.getItem(ADMIN_TOKEN_KEY);
    if (token) {
      try {
        await fetch('/api/admin/logout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        }).catch(() => null);
      } catch {
        // ignore
      }
    }
    setIsDeveloperMode(false);
    sessionStorage.removeItem(DEV_AUTH_KEY);
    sessionStorage.removeItem(ADMIN_TOKEN_KEY);
    setShowAdminPanel(false);
    setEditingCard(null);
  };

  // Handle Single or Multiple File Selection for Any File Type (uploads directly to Google Drive)
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files: File[] = e.target.files ? Array.from(e.target.files) : [];
    setFileReadError('');
    if (files.length === 0) return;

    setFormSelectedFiles(files);

    if (files.length === 1) {
      const file = files[0];
      setFormFileName(file.name);
      setFormFileType(file.type || 'application/octet-stream');
      setFormFileSize(file.size);

      if (!formTitle) {
        const nameWithoutExt = file.name.replace(/\.[^/.]+$/, '').replace(/[-_]/g, ' ');
        setFormTitle(nameWithoutExt.toUpperCase());
      }

      if (!isSlugManuallyEdited || !formUrlSlug) {
        setFormUrlSlug(file.name);
      }

      setFormFileData('');
      setFormHtmlContent('');
    } else {
      const totalBytes = files.reduce((sum, f) => sum + f.size, 0);
      setFormFileName(`${files.length} files selected`);
      setFormFileType('multiple');
      setFormFileSize(totalBytes);
      if (!formTitle) {
        const firstTitle = files[0].name.replace(/\.[^/.]+$/, '').replace(/[-_]/g, ' ');
        setFormTitle(firstTitle.toUpperCase());
      }
      setFormFileData('');
      setFormHtmlContent('');
    }
  };

  // Open Edit Modal for a specific card
  const handleOpenEdit = (card: ArchiveCardButton) => {
    setEditingCard(card);
    setIsAddMode(false);
    setFormTitle(card.title);
    setFormSubtitle(card.subtitle);
    setFormUrlSlug(card.urlSlug || getCardSlug(card));
    setIsSlugManuallyEdited(true);
    const resolvedType =
      card.targetType ||
      (card.children && card.children.length >= 0
        ? 'folder'
        : card.driveFileId || card.fileData || card.htmlContent || card.hasFileData
        ? 'file'
        : 'url');
    setFormTargetType(resolvedType);
    setFormLink(card.link || '');
    setFormHtmlContent(card.htmlContent || '');
    setFormFileName(card.fileName || '');
    setFormFileType(card.fileType || '');
    setFormFileData(card.fileData || card.htmlContent || '');
    setFormFileSize(card.fileSize);
    setFormSelectedFiles([]);
    setFormIsSecured(Boolean(card.isSecured));
    setFormAllowedEmailsText((card.allowedEmails || []).join(', '));
    setIsSavingCard(false);
    setFormOpenInNewTab(card.openInNewTab ?? true);
    setFormIcon(card.iconName || (resolvedType === 'folder' ? 'Folder' : 'Briefcase'));
    setFormTheme(card.colorTheme || 'emerald');
    setFormBadge(card.badgeText || '');
    setFileReadError('');

    // Only load legacy Firebase file payload when NOT stored on Google Drive
    if (!card.driveFileId && !card.fileData && (card.hasFileData || card.targetType === 'file')) {
      loadFileFromCloud(card).then((data) => {
        if (data) {
          setFormFileData(data);
          card.fileData = data;
        }
      });
    }
  };

  // Open Add Modal
  const handleOpenAdd = () => {
    setEditingCard(null);
    setIsAddMode(true);
    setFormTitle('');
    setFormSubtitle('');
    setFormUrlSlug('');
    setIsSlugManuallyEdited(false);
    setFormTargetType('url');
    setFormLink('https://');
    setFormHtmlContent('');
    setFormFileName('');
    setFormFileType('');
    setFormFileData('');
    setFormFileSize(undefined);
    setFormSelectedFiles([]);
    setFormIsSecured(false);
    setFormAllowedEmailsText('');
    setIsSavingCard(false);
    setFormOpenInNewTab(true);
    setFormIcon('BookOpen');
    setFormTheme('emerald');
    setFormBadge('');
    setFileReadError('');
  };

  // Save Card (Add or Edit — uploads files to Google Drive, zero file bytes saved to Firebase)
  const handleSaveCard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formTitle.trim() && !(formTargetType === 'file' && formSelectedFiles.length > 0)) return;

    const parsedAllowedEmails: string[] = Array.from(
      new Set<string>(
        formAllowedEmailsText
          .split(/[\s,;]+/)
          .map((s) => s.trim().toLowerCase())
          .filter((s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s))
      )
    );

    const executeSave = async () => {
      setIsSavingCard(true);
      setFileReadError('');

      try {
        const targetType = formTargetType;
        const activePath = folderPathRef.current;
        let workingTree = rootCardsRef.current;
        const cfg = driveConfigRef.current;

        const isFolderSecured = isCardOrPathSecured(null, activePath, workingTree);
        const effectiveSecured = Boolean(formIsSecured || isFolderSecured);
        const effectiveEmails: string[] = Array.from(
          new Set<string>([
            ...(cfg?.approvedEmails || []),
            ...parsedAllowedEmails,
            ...getEffectiveAllowedEmails(null, activePath, workingTree, []),
          ])
        );

        // 1. FILE UPLOAD OR HTML UPLOAD TO GOOGLE DRIVE
        if (targetType === 'file' && formSelectedFiles.length > 0) {
          const activeCfg = cfg?.driveEmail ? cfg : await handleConnectDrive(true);
          if (!activeCfg?.driveEmail) {
            throw new Error('Please connect a Google Drive Gmail account first.');
          }
          const accessToken = await ensureDriveAccessToken(activeCfg.driveEmail, true);
          const rootFolderId = await ensureDriveRootFolder(accessToken, activeCfg.driveRootFolderId);
          const { targetFolderId, newFolderIds } = await ensureDriveFolderForPath(
            activePath,
            workingTree,
            rootFolderId,
            accessToken
          );
          workingTree = applyDriveFolderIdsToTree(workingTree, newFolderIds);

          const mergedEmails: string[] = Array.from(
            new Set<string>([...(activeCfg.approvedEmails || []), ...effectiveEmails])
          );

          if (!isAddMode && editingCard && formSelectedFiles.length === 1) {
            const file = formSelectedFiles[0];
            let driveRes;
            if (editingCard.driveFileId) {
              driveRes = await replaceDriveFileContent(
                editingCard.driveFileId,
                file,
                file.name,
                file.type || 'application/octet-stream',
                accessToken
              );
              await syncDriveFilePermissions(
                editingCard.driveFileId,
                effectiveSecured,
                mergedEmails,
                accessToken
              );
            } else {
              driveRes = await uploadFileToDrive({
                file,
                fileName: file.name,
                mimeType: file.type || 'application/octet-stream',
                parentFolderId: targetFolderId,
                isSecured: effectiveSecured,
                approvedEmails: mergedEmails,
                accessToken,
              });
              deleteFileFromCloud(editingCard.id).catch(() => {});
            }

            const isHtmlFile =
              file.type.includes('html') || /\.(html|htm)$/i.test(file.name);
            const updatedCard: ArchiveCardButton = {
              ...editingCard,
              title: formTitle.trim() || file.name,
              subtitle: formSubtitle.trim(),
              urlSlug: formUrlSlug.trim()
                ? sanitizeSlug(formUrlSlug.trim())
                : sanitizeSlug(file.name),
              targetType: isHtmlFile ? 'html' : 'file',
              link: '',
              fileName: file.name,
              fileType: file.type || driveRes.driveMimeType || 'application/octet-stream',
              fileSize: driveRes.fileSize || file.size,
              fileData: undefined,
              htmlContent: undefined,
              hasFileData: false,
              storageProvider: 'gdrive',
              driveFileId: driveRes.driveFileId,
              driveFolderId: targetFolderId,
              driveMimeType: driveRes.driveMimeType,
              driveWebViewLink: driveRes.driveWebViewLink,
              driveEmbedUrl: driveRes.driveEmbedUrl,
              isSecured: formIsSecured,
              allowedEmails: parsedAllowedEmails,
              openInNewTab: formOpenInNewTab,
              iconName: formIcon || 'BookOpen',
              colorTheme: formTheme,
              badgeText: formBadge.trim(),
            };
            const list = getCardsAtPath(workingTree, activePath).map((c) =>
              c.id === editingCard.id ? updatedCard : c
            );
            workingTree = updateCardsAtPath(workingTree, activePath, list);
          } else {
            const newCards: ArchiveCardButton[] = [];
            for (const file of formSelectedFiles) {
              const uploaded = await uploadFileToDrive({
                file,
                fileName: file.name,
                mimeType: file.type || 'application/octet-stream',
                parentFolderId: targetFolderId,
                isSecured: effectiveSecured,
                approvedEmails: mergedEmails,
                accessToken,
              });
              const isHtmlFile =
                file.type.includes('html') || /\.(html|htm)$/i.test(file.name);
              const singleTitle =
                formSelectedFiles.length === 1 && formTitle.trim()
                  ? formTitle.trim()
                  : file.name.replace(/\.[^/.]+$/, '').replace(/[-_]+/g, ' ').trim() || file.name;

              newCards.push({
                id: `card-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
                title: singleTitle,
                subtitle:
                  formSubtitle.trim() || `${file.name} • ${(file.size / 1024).toFixed(1)} KB`,
                urlSlug:
                  formSelectedFiles.length === 1 && formUrlSlug.trim()
                    ? sanitizeSlug(formUrlSlug.trim())
                    : sanitizeSlug(file.name || singleTitle),
                targetType: isHtmlFile ? 'html' : 'file',
                link: '',
                fileName: file.name,
                fileType: file.type || uploaded.driveMimeType || 'application/octet-stream',
                fileSize: uploaded.fileSize || file.size,
                hasFileData: false,
                storageProvider: 'gdrive',
                driveFileId: uploaded.driveFileId,
                driveFolderId: targetFolderId,
                driveMimeType: uploaded.driveMimeType,
                driveWebViewLink: uploaded.driveWebViewLink,
                driveEmbedUrl: uploaded.driveEmbedUrl,
                isSecured: formIsSecured,
                allowedEmails: parsedAllowedEmails,
                openInNewTab: formOpenInNewTab,
                iconName: formIcon || (isHtmlFile ? 'FileText' : 'Layers'),
                colorTheme: formTheme,
                badgeText: formBadge.trim() || (formIsSecured ? 'Secured' : 'Drive File'),
                createdAt: Date.now(),
              });
            }
            const list = getCardsAtPath(workingTree, activePath);
            workingTree = updateCardsAtPath(workingTree, activePath, [...list, ...newCards]);
          }

          await saveRootTree(workingTree);
          setEditingCard(null);
          setIsAddMode(false);
          setShareToast({
            message: `Uploaded ${formSelectedFiles.length} file(s) directly to Google Drive!`,
            url: '',
          });
          setTimeout(() => setShareToast(null), 3500);
          return;
        }

        // 2. PASTED HTML: Upload directly to Google Drive if Drive is connected
        if (
          targetType === 'html' &&
          formHtmlContent.trim() &&
          (cfg?.driveEmail || editingCard?.driveFileId)
        ) {
          const activeCfg = cfg?.driveEmail ? cfg : await handleConnectDrive(true);
          if (activeCfg?.driveEmail) {
            const accessToken = await ensureDriveAccessToken(activeCfg.driveEmail, true);
            const rootFolderId = await ensureDriveRootFolder(
              accessToken,
              activeCfg.driveRootFolderId
            );
            const { targetFolderId, newFolderIds } = await ensureDriveFolderForPath(
              activePath,
              workingTree,
              rootFolderId,
              accessToken
            );
            workingTree = applyDriveFolderIdsToTree(workingTree, newFolderIds);

            const slugName =
              sanitizeSlug(formUrlSlug.trim() || formTitle.trim() || 'document') || 'document';
            const htmlFileName = slugName.endsWith('.html') ? slugName : `${slugName}.html`;
            const htmlFile = new File([formHtmlContent], htmlFileName, {
              type: 'text/html;charset=utf-8',
            });

            const mergedEmails: string[] = Array.from(
              new Set<string>([...(activeCfg.approvedEmails || []), ...effectiveEmails])
            );

            let driveRes;
            if (!isAddMode && editingCard?.driveFileId) {
              driveRes = await replaceDriveFileContent(
                editingCard.driveFileId,
                htmlFile,
                htmlFileName,
                'text/html;charset=utf-8',
                accessToken
              );
              await syncDriveFilePermissions(
                editingCard.driveFileId,
                effectiveSecured,
                mergedEmails,
                accessToken
              );
            } else {
              driveRes = await uploadFileToDrive({
                file: htmlFile,
                fileName: htmlFileName,
                mimeType: 'text/html;charset=utf-8',
                parentFolderId: targetFolderId,
                isSecured: effectiveSecured,
                approvedEmails: mergedEmails,
                accessToken,
              });
            }

            const cardId = isAddMode
              ? `card-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
              : editingCard!.id;
            const cardObj: ArchiveCardButton = {
              id: cardId,
              title: formTitle.trim(),
              subtitle: formSubtitle.trim(),
              urlSlug: sanitizeSlug(formUrlSlug.trim() || htmlFileName),
              targetType: 'html',
              link: '',
              fileName: htmlFileName,
              fileType: 'text/html',
              fileSize: htmlFile.size,
              hasFileData: false,
              storageProvider: 'gdrive',
              driveFileId: driveRes.driveFileId,
              driveFolderId: targetFolderId,
              driveMimeType: driveRes.driveMimeType,
              driveWebViewLink: driveRes.driveWebViewLink,
              driveEmbedUrl: driveRes.driveEmbedUrl,
              isSecured: formIsSecured,
              allowedEmails: parsedAllowedEmails,
              openInNewTab: formOpenInNewTab,
              iconName: formIcon || 'FileText',
              colorTheme: formTheme,
              badgeText: formBadge.trim() || (formIsSecured ? 'Secured' : 'Drive HTML'),
              createdAt: isAddMode ? Date.now() : editingCard?.createdAt || Date.now(),
            };

            const list = getCardsAtPath(workingTree, activePath);
            const nextList = isAddMode
              ? [...list, cardObj]
              : list.map((c) => (c.id === cardId ? cardObj : c));
            await saveRootTree(updateCardsAtPath(workingTree, activePath, nextList));
            setEditingCard(null);
            setIsAddMode(false);
            setShareToast({ message: `"${cardObj.title}" saved to Google Drive!`, url: '' });
            setTimeout(() => setShareToast(null), 3000);
            return;
          }
        }

        // 3. METADATA EDIT / FOLDER / WEB URL / LEGACY FALLBACK
        const finalSlug = formUrlSlug.trim()
          ? sanitizeSlug(formUrlSlug.trim())
          : sanitizeSlug(formFileName || formTitle || 'item');
        const cardId = isAddMode
          ? `card-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
          : editingCard!.id;

        let finalLink = targetType === 'url' ? formLink.trim() || 'https://' : '';
        let finalHtml = targetType === 'html' ? formHtmlContent : '';
        let finalFileData = targetType === 'html' ? formHtmlContent : targetType === 'file' ? formFileData : '';

        // Sync existing Google Drive item renames or permission changes
        if (!isAddMode && editingCard && cfg?.driveEmail) {
          if (editingCard.driveFileId) {
            const accessToken = await ensureDriveAccessToken(cfg.driveEmail, true);
            if (formTitle.trim() !== editingCard.title && !editingCard.fileName) {
              await renameDriveItem(editingCard.driveFileId, formTitle.trim(), accessToken);
            }
            if (
              formIsSecured !== Boolean(editingCard.isSecured) ||
              parsedAllowedEmails.join(',') !== (editingCard.allowedEmails || []).join(',')
            ) {
              await syncDriveFilePermissions(
                editingCard.driveFileId,
                effectiveSecured,
                effectiveEmails,
                accessToken
              );
            }
          } else if (editingCard.targetType === 'folder') {
            if (editingCard.driveFolderId && formTitle.trim() !== editingCard.title) {
              const accessToken = await ensureDriveAccessToken(cfg.driveEmail, true);
              await renameDriveItem(editingCard.driveFolderId, formTitle.trim(), accessToken);
            }
            if (formIsSecured !== Boolean(editingCard.isSecured)) {
              const affected = collectDriveIdsInSubtree(
                { ...editingCard, isSecured: formIsSecured, allowedEmails: parsedAllowedEmails },
                effectiveSecured
              );
              if (affected.length > 0) {
                const accessToken = await ensureDriveAccessToken(cfg.driveEmail, true);
                for (const item of affected) {
                  const merged = Array.from(new Set([...effectiveEmails, ...item.allowedEmails]));
                  await syncDriveFilePermissions(item.driveFileId, item.isSecured, merged, accessToken);
                }
              }
            }
          }
        }

        const isDriveBacked = Boolean(!isAddMode && editingCard?.driveFileId);
        if (!isDriveBacked && finalFileData) {
          await idbSet(`file_${cardId}`, finalFileData);
        }

        const cardData: ArchiveCardButton = {
          id: cardId,
          title: formTitle.trim(),
          subtitle: formSubtitle.trim(),
          urlSlug: finalSlug,
          targetType,
          link: finalLink,
          htmlContent: isDriveBacked ? undefined : finalHtml || undefined,
          fileName: formFileName.trim() || editingCard?.fileName || undefined,
          fileType: formFileType || editingCard?.fileType || undefined,
          fileData: isDriveBacked ? undefined : finalFileData || editingCard?.fileData || undefined,
          hasFileData: isDriveBacked
            ? false
            : Boolean(finalFileData || finalHtml || (targetType === 'file' && editingCard?.hasFileData)),
          fileSize: formFileSize || editingCard?.fileSize || undefined,
          storageProvider:
            !isAddMode && editingCard?.storageProvider
              ? editingCard.storageProvider
              : targetType === 'url'
              ? 'url'
              : undefined,
          driveFileId: !isAddMode ? editingCard?.driveFileId : undefined,
          driveFolderId: !isAddMode ? editingCard?.driveFolderId : undefined,
          driveMimeType: !isAddMode ? editingCard?.driveMimeType : undefined,
          driveWebViewLink: !isAddMode ? editingCard?.driveWebViewLink : undefined,
          driveEmbedUrl: !isAddMode ? editingCard?.driveEmbedUrl : undefined,
          isSecured: formIsSecured,
          allowedEmails: parsedAllowedEmails,
          children: targetType === 'folder' ? (isAddMode ? [] : editingCard?.children || []) : undefined,
          openInNewTab: formOpenInNewTab,
          iconName: formIcon || (targetType === 'folder' ? 'Folder' : 'BookOpen'),
          colorTheme: formTheme,
          badgeText: formBadge.trim(),
          createdAt: isAddMode ? Date.now() : editingCard?.createdAt || Date.now(),
        };

        const updated = isAddMode
          ? [...currentCards, cardData]
          : currentCards.map((c) => (c.id === cardId ? cardData : c));

        setEditingCard(null);
        setIsAddMode(false);
        await saveCurrentCards(updated);

        if (!isDriveBacked && finalFileData) {
          setSyncStatus('syncing');
          saveFileToCloud(cardId, formFileName.trim(), formFileType, finalFileData, (status) => {
            setShareToast({ message: status, url: '' });
          })
            .then(() => {
              setSyncStatus('synced');
              setShareToast({ message: `"${formTitle.trim()}" saved & synced!`, url: '' });
              setTimeout(() => setShareToast(null), 3000);
            })
            .catch(() => setSyncStatus('synced'));
        }
      } catch (saveErr: any) {
        console.error('Error saving card:', saveErr);
        setFileReadError(`Failed to save: ${saveErr?.message || 'Save error'}`);
      } finally {
        setIsSavingCard(false);
      }
    };

    const willMutateExistingDrive =
      !isAddMode &&
      Boolean(editingCard?.driveFileId || editingCard?.driveFolderId) &&
      (formSelectedFiles.length > 0 ||
        formTitle.trim() !== editingCard?.title ||
        formIsSecured !== Boolean(editingCard?.isSecured) ||
        (formTargetType === 'html' && Boolean(formHtmlContent.trim())));

    if (willMutateExistingDrive && editingCard) {
      setConfirmDialog({
        title: `Update "${editingCard.title}" in Google Drive?`,
        message: `This will update the file or permissions directly in your connected Google Drive (${driveConfigRef.current?.driveEmail || 'Drive'}).`,
        confirmLabel: 'Save & Update Drive',
        variant: 'primary',
        onConfirm: async () => {
          setIsConfirmBusy(true);
          try {
            await executeSave();
            setConfirmDialog(null);
          } finally {
            setIsConfirmBusy(false);
          }
        },
      });
      return;
    }

    await executeSave();
  };

  // Delete Card (uses DriveConfirmModal and deletes associated Drive files/folders when connected)
  const handleDeleteCard = async (id: string) => {
    const cardToDelete = currentCards.find((c) => c.id === id);
    if (!cardToDelete) return;
    const isFolder = cardToDelete.targetType === 'folder';
    const driveItems = collectDriveIdsInSubtree(cardToDelete);
    const hasDriveFolder = Boolean(cardToDelete.driveFolderId);

    const msg = isFolder
      ? `Delete Sub Folder "${cardToDelete.title}" and all its internal items?${
          driveItems.length > 0 || hasDriveFolder
            ? ` This will also delete ${driveItems.length} file(s) from Google Drive.`
            : ''
        }`
      : `Delete "${cardToDelete.title}"?${
          cardToDelete.driveFileId ? ' This will also delete the file from Google Drive.' : ''
        }`;

    setConfirmDialog({
      title: `Delete "${cardToDelete.title}"?`,
      message: msg,
      details: driveItems.length > 0 ? [`${driveItems.length} Google Drive file(s) will be deleted`] : undefined,
      confirmLabel: 'Delete Permanently',
      variant: 'danger',
      onConfirm: async () => {
        setIsConfirmBusy(true);
        try {
          const cfg = driveConfigRef.current;
          if ((driveItems.length > 0 || (isFolder && cardToDelete.driveFolderId)) && cfg?.driveEmail) {
            try {
              const accessToken = await ensureDriveAccessToken(cfg.driveEmail, true);
              for (const item of driveItems) {
                await deleteDriveFile(item.driveFileId, accessToken).catch(() => {});
              }
              if (isFolder && cardToDelete.driveFolderId) {
                await deleteDriveFile(cardToDelete.driveFolderId, accessToken).catch(() => {});
              }
            } catch (driveErr) {
              console.warn('Drive deletion warning:', driveErr);
            }
          }

          const latestList = getCardsAtPath(rootCardsRef.current, folderPathRef.current);
          const updated = latestList.filter((c) => c.id !== id);
          deleteFileFromCloud(id).catch(() => {});
          await saveCurrentCards(updated);
          setConfirmDialog(null);
        } finally {
          setIsConfirmBusy(false);
        }
      },
    });
  };

  // Move Card Up/Down
  const handleMoveCard = (index: number, direction: 'up' | 'down') => {
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= currentCards.length) return;
    const newCards = [...currentCards];
    const temp = newCards[index];
    newCards[index] = newCards[targetIndex];
    newCards[targetIndex] = temp;
    saveCurrentCards(newCards);
  };

  // Reset to Defaults (uses DriveConfirmModal, never window.confirm)
  const handleResetDefaults = () => {
    setConfirmDialog({
      title: 'Reset Archives to Defaults?',
      message: 'Reset root archive buttons back to the default BCS & SSC cards?',
      confirmLabel: 'Reset Defaults',
      variant: 'warning',
      onConfirm: async () => {
        setIsConfirmBusy(true);
        try {
          setRootCards(INITIAL_CARDS);
          setFolderPath([]);
          const serialized = JSON.stringify(INITIAL_CARDS);
          localStorage.setItem(STORAGE_KEY, serialized);

          try {
            setSyncStatus('syncing');
            const docRef = doc(db, 'archive_settings', FIRESTORE_DOC_PATH);
            await setDoc(
              docRef,
              {
                cards: serialized,
                updatedAt: new Date().toISOString(),
                updatedBy: 'developer-admin-reset',
              },
              { merge: true }
            );
            setSyncStatus('synced');
          } catch (err) {
            console.warn('Reset sync notice:', err);
          }
          setConfirmDialog(null);
        } finally {
          setIsConfirmBusy(false);
        }
      },
    });
  };

  // Helper: Check if the active user is an approved non-admin viewer (strictly View-Only)
  const isStrictViewOnlyUser = (card: ArchiveCardButton, path: string[]): boolean => {
    const secured = isCardOrPathSecured(card, path, rootCardsRef.current);
    if (!secured) return false;
    if (isDeveloperMode || isSuperAdmin) return false;
    if (
      driveConfigRef.current?.driveEmail &&
      user?.email?.toLowerCase() === driveConfigRef.current.driveEmail.toLowerCase()
    ) {
      return false;
    }
    return true;
  };

  // Open file in an independent new browser window / tab
  const handleOpenInNewWindow = async (card: ArchiveCardButton) => {
    const activePath = folderPathRef.current;
    if (
      !isUserAuthorizedForCard(
        card,
        activePath,
        rootCardsRef.current,
        user?.email,
        isDeveloperMode,
        driveConfigRef.current
      )
    ) {
      setSecuredGate({ card, folderPath: activePath });
      return;
    }

    // Secured approved non-admin viewers MUST view inside the protected View-Only viewer (never raw URL/new tab)
    if (isStrictViewOnlyUser(card, activePath)) {
      setIndependentWindowCard(card);
      setIndependentFolderPath(activePath);
      return;
    }

    const isHtml = isHtmlCard(card);

    // 1. Google Drive stored files (non-restricted admin/public)
    if (card.driveFileId) {
      if (isHtml && !isCardOrPathSecured(card, activePath, rootCardsRef.current)) {
        const shareUrl = getCardShareableUrl(card, activePath, rootCardsRef.current);
        const newWin = window.open('', '_blank');
        try {
          const res = await fetch(`/api/drive/public-file/${encodeURIComponent(card.driveFileId)}`);
          if (res.ok) {
            const htmlText = await res.text();
            if (htmlText) {
              openHtmlDirectlyInWindow(newWin || window, htmlText, card.title, shareUrl);
              return;
            }
          }
        } catch {}
        if (newWin) {
          newWin.location.href = getDrivePreviewUrl(card.driveFileId);
          return;
        }
      }
      window.open(getDrivePreviewUrl(card.driveFileId), '_blank', 'noopener,noreferrer');
      return;
    }

    // 2. Direct HTML / .html / .htm file: open in a new window directly without modal
    if (isHtml) {
      // Static HTML URL card
      if (
        card.targetType === 'url' &&
        card.link &&
        card.link !== '#' &&
        !card.fileData &&
        !card.htmlContent &&
        !card.hasFileData
      ) {
        const targetHref =
          card.link.startsWith('http') || card.link.startsWith('/') ? card.link : `/${card.link}`;
        const newWin = window.open(targetHref, '_blank');
        if (!newWin) {
          window.location.href = targetHref;
        }
        return;
      }

      const shareUrl = getCardShareableUrl(card, activePath, rootCardsRef.current);
      let data = card.htmlContent || card.fileData;

      // Open window synchronously on user click so popup blocker never blocks async cloud fetch
      const newWin = window.open('', '_blank');

      if (!data && (card.hasFileData || card.targetType === 'file' || card.targetType === 'html')) {
        if (newWin) {
          try {
            newWin.document.write(
              `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Loading ${card.title}...</title><style>body{margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:#0f172a;color:#f8fafc;font-family:system-ui,sans-serif;}</style></head><body><div>Loading ${card.fileName || card.title}...</div></body></html>`
            );
          } catch {}
        }
        data = await loadFileFromCloud(card);
      }

      if (data) {
        openHtmlDirectlyInWindow(newWin || window, data, card.title, shareUrl);
        return;
      } else if (newWin) {
        newWin.close();
      }
    }

    let data = card.fileData || card.htmlContent;
    if (!data && (card.hasFileData || card.targetType === 'file' || card.targetType === 'html')) {
      data = await loadFileFromCloud(card);
    }

    // 3. Legacy uploaded file data (PDF, Image, etc.)
    if (data) {
      const isPdf =
        data.startsWith('data:application/pdf') ||
        card.fileType?.includes('pdf') ||
        card.fileName?.endsWith('.pdf');

      if (isPdf) {
        try {
          const parts = data.split(',');
          const byteString = atob(parts[1] || '');
          const mimeMatch = parts[0].match(/:(.*?);/);
          const mime = (mimeMatch && mimeMatch[1]) || 'application/pdf';
          const ab = new ArrayBuffer(byteString.length);
          const ia = new Uint8Array(ab);
          for (let i = 0; i < byteString.length; i++) {
            ia[i] = byteString.charCodeAt(i);
          }
          const blob = new Blob([ab], { type: mime });
          const blobUrl = URL.createObjectURL(blob);
          const newWin = window.open(blobUrl, '_blank');
          if (!newWin) {
            window.location.href = blobUrl;
          }
          return;
        } catch {
          window.open(data, '_blank');
          return;
        }
      }

      const newWin = window.open(data, '_blank');
      if (!newWin) {
        handleDownloadFile({ ...card, fileData: data });
      }
      return;
    }

    // 4. Web URL
    if (card.link && card.link !== '#') {
      const newWin = window.open(card.link, '_blank');
      if (!newWin) {
        window.location.href = card.link;
      }
      return;
    }
  };

  // Download file helper (blocked for Secured View-Only viewers)
  const handleDownloadFile = async (card: ArchiveCardButton) => {
    const activePath = folderPathRef.current;
    if (
      !isUserAuthorizedForCard(
        card,
        activePath,
        rootCardsRef.current,
        user?.email,
        isDeveloperMode,
        driveConfigRef.current
      )
    ) {
      setSecuredGate({ card, folderPath: activePath });
      return;
    }

    if (isStrictViewOnlyUser(card, activePath)) {
      setShareToast({
        message: 'Downloads are disabled for Secured View-Only resources.',
        url: '',
      });
      setTimeout(() => setShareToast(null), 3000);
      return;
    }

    if (card.driveFileId) {
      window.open(getDriveDownloadUrl(card.driveFileId), '_blank', 'noopener,noreferrer');
      return;
    }

    let rawData = card.fileData || card.htmlContent;
    if (!rawData && (card.hasFileData || card.targetType === 'file' || card.targetType === 'html')) {
      rawData = await loadFileFromCloud(card);
    }
    if (!rawData) return;
    const dl = document.createElement('a');
    if (rawData.startsWith('data:')) {
      dl.href = rawData;
    } else {
      const blob = new Blob([rawData], { type: 'text/html;charset=utf-8' });
      dl.href = URL.createObjectURL(blob);
    }
    dl.download = card.fileName || `${sanitizeSlug(card.title)}.html`;
    document.body.appendChild(dl);
    dl.click();
    document.body.removeChild(dl);
  };

  // Back to Archives from Independent Window
  const handleBackToArchives = () => {
    setIndependentWindowCard(null);
    const targetPath = independentFolderPath.length > 0 ? independentFolderPath : folderPath;
    setFolderPath(targetPath);
    const folderUrl = getFolderPathUrl(targetPath, rootCardsRef.current);
    window.history.pushState({ folderPath: targetPath }, '', folderUrl);
  };

  // Click card handler: Enforces Secured access & View-Only mode, supports folders, Drive files, HTML, URLs
  const handleCardClick = async (card: ArchiveCardButton) => {
    const activePath = folderPathRef.current;
    if (
      !isUserAuthorizedForCard(
        card,
        activePath,
        rootCardsRef.current,
        user?.email,
        isDeveloperMode,
        driveConfigRef.current
      )
    ) {
      setSecuredGate({ card, folderPath: activePath });
      return;
    }

    if (card.targetType === 'folder') {
      navigateToFolder([...activePath, card.id]);
      return;
    }

    const viewOnly = isStrictViewOnlyUser(card, activePath);

    // Non-view-only HTML or openInNewTab web links can open directly
    if (!viewOnly && (isHtmlCard(card) || (card.openInNewTab && !card.driveFileId))) {
      handleOpenInNewWindow(card);
      return;
    }

    // Open Drive files or Secured View-Only items in the in-app full-window viewer
    setIndependentWindowCard(card);
    setIndependentFolderPath(activePath);
    const cardUrl = getCardShareableUrl(card, activePath, rootCardsRef.current);
    window.history.pushState({ folderPath: activePath, cardId: card.id }, '', cardUrl);

    if (!card.driveFileId && !card.fileData && !card.htmlContent && (card.hasFileData || card.targetType === 'file' || card.targetType === 'html')) {
      loadFileFromCloud(card).then((data) => {
        if (data) {
          setIndependentWindowCard((prev) => (prev && prev.id === card.id ? { ...prev, fileData: data } : prev));
        }
      });
    }
  };

  if (isOpeningDirectHtml) {
    return (
      <div className="fixed inset-0 w-screen h-screen z-[999999] bg-slate-950 flex flex-col items-center justify-center text-white p-6 text-center">
        <Loader2 className="w-10 h-10 text-emerald-400 animate-spin mb-4" />
        <h3 className="text-base sm:text-lg font-semibold">Opening HTML Document...</h3>
      </div>
    );
  }

  return (
    <div
      id="archives-section"
      className={
        isExplorerMode
          ? 'w-full h-full p-0 m-0'
          : 'container mx-auto px-4 md:px-6 py-8 max-w-6xl'
      }
    >
      {/* If File Explorer Mode is Enabled: Render pure full screen Windows 11 Explorer interface */}
      {isExplorerMode ? (
        <div className="w-full h-full fixed inset-0 z-50 overflow-hidden animate-in fade-in duration-200">
          <Windows11Explorer
            cards={currentCards}
            rootCards={rootCards}
            folderPath={folderPath}
            isDark={isDark}
            isAdmin={isDeveloperMode}
            onNavigateFolder={navigateToFolder}
            onNavigateBack={navigateBackToParent}
            onCardClick={handleCardClick}
            onOpenAddModal={handleOpenAdd}
            onOpenEditModal={handleOpenEdit}
            onDeleteCard={handleDeleteCard}
            onSaveCurrentCards={saveCurrentCards}
            onOpenUpload={() => setShowDriveUploadModal(true)}
            onCloseExplorer={handleToggleExplorerMode}
            onCopyShareUrl={handleCopyCardUrl}
            onToggleSecured={handleToggleCardSecured}
            onOpenMoveModal={(card) => setMovingCard(card)}
            onPasteExplorerItem={handlePasteFromExplorer}
          />
        </div>
      ) : (
        <>
          {/* Direct Share Link Banner */}
          {directLinkCard && (
            <div
              className={`mb-6 p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-4 animate-in fade-in slide-in-from-top-4 shadow-lg ${
                isDark
                  ? 'bg-gradient-to-r from-emerald-950/80 via-gray-900 to-teal-950/80 border-emerald-500/50 text-white'
                  : 'bg-gradient-to-r from-emerald-50 via-teal-50 to-emerald-100 border-emerald-300 text-slate-900'
              }`}
            >
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-xl bg-emerald-600 text-white shadow shrink-0">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-500 dark:text-emerald-400 border border-emerald-500/30">
                      Opened from Shared URL
                    </span>
                    <span className="text-xs text-gray-400 font-mono">
                      {getCardSlug(directLinkCard)}
                    </span>
                  </div>
                  <h4 className="text-base font-bold mt-0.5">
                    {directLinkCard.title}
                  </h4>
                  <p className={`text-xs ${isDark ? 'text-gray-300' : 'text-slate-600'}`}>
                    {directLinkCard.subtitle || 'Directly accessed file from shared link.'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={() => handleCardClick(directLinkCard)}
                  className="px-4 py-2 text-xs sm:text-sm font-semibold rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white shadow-md transition flex items-center gap-2"
                >
                  <Eye className="w-4 h-4" />
                  <span>Open File</span>
                </button>
                <button
                  onClick={(e) => handleCopyCardUrl(directLinkCard, e)}
                  className={`px-3 py-2 text-xs font-semibold rounded-xl border transition flex items-center gap-1.5 ${
                    copiedId === directLinkCard.id
                      ? 'bg-emerald-600 text-white border-emerald-500'
                      : isDark
                      ? 'bg-gray-800 hover:bg-gray-700 text-gray-200 border-gray-700'
                      : 'bg-white hover:bg-slate-100 text-slate-800 border-slate-300'
                  }`}
                  title="Copy link"
                >
                  {copiedId === directLinkCard.id ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-white" />
                      <span>Copied!</span>
                    </>
                  ) : (
                    <>
                      <Share2 className="w-3.5 h-3.5 text-emerald-500" />
                      <span className="hidden sm:inline">Share Link</span>
                    </>
                  )}
                </button>
                <button
                  onClick={() => setDirectLinkCard(null)}
                  className="p-2 rounded-xl text-gray-400 hover:text-white hover:bg-gray-700/40 transition"
                  title="Dismiss banner"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {/* Breadcrumb Trail & Sub-folder Navigation Header */}
          {folderPath.length > 0 && (
            <div className="mb-6 flex flex-wrap items-center gap-2 text-xs sm:text-sm font-medium animate-in fade-in duration-200">
              <button
                onClick={() => navigateToFolder([])}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border transition ${
                  isDark
                    ? 'bg-gray-800 hover:bg-gray-700 text-gray-300 hover:text-white border-gray-700'
                    : 'bg-white hover:bg-slate-100 text-slate-700 hover:text-slate-900 border-slate-300 shadow-sm'
                }`}
              >
                <Home className="w-3.5 h-3.5" />
                <span>Archives Home</span>
              </button>

              {breadcrumbTrail.map((crumb, idx) => {
                const isLast = idx === breadcrumbTrail.length - 1;
                return (
                  <React.Fragment key={crumb.id}>
                    <ChevronRight className="w-4 h-4 text-gray-400" />
                    <button
                      onClick={() => navigateToFolder(crumb.path)}
                      disabled={isLast}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border transition ${
                        isLast
                          ? isDark
                            ? 'bg-emerald-950/80 border-emerald-500/40 text-emerald-300 font-bold'
                            : 'bg-emerald-50 border-emerald-300 text-emerald-800 font-bold shadow-sm'
                          : isDark
                          ? 'bg-gray-800 hover:bg-gray-700 text-gray-300 hover:text-white border-gray-700'
                          : 'bg-white hover:bg-slate-100 text-slate-700 hover:text-slate-900 border-slate-300 shadow-sm'
                      }`}
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      <span>{crumb.title}</span>
                    </button>
                  </React.Fragment>
                );
              })}

              <button
                onClick={navigateBackToParent}
                className={`ml-auto flex items-center gap-1.5 px-3 py-1.5 rounded-lg border transition text-xs font-semibold ${
                  isDark
                    ? 'bg-gray-800 hover:bg-gray-700 text-emerald-400 border-gray-700'
                    : 'bg-white hover:bg-slate-50 text-emerald-700 border-slate-300 shadow-sm'
                }`}
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to Parent</span>
              </button>
            </div>
          )}

          {/* Top Banner & Title Area */}
          <div
            className={`flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-6 border-b transition-colors ${
              isDark ? 'border-gray-800' : 'border-slate-200'
            }`}
          >
            <div>
              <div className="flex items-center gap-2.5">
                <h2
                  className={`text-2xl md:text-3xl font-bold tracking-tight flex items-center gap-2.5 ${
                    isDark ? 'text-white' : 'text-slate-900'
                  }`}
                >
                  {currentFolderCard ? (
                    <>
                      <Folder className="w-7 h-7 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span>{currentFolderCard.title}</span>
                    </>
                  ) : (
                    'Archives & Resources'
                  )}
                </h2>
                <span
                  className={`px-2.5 py-0.5 text-xs font-semibold rounded-full border ${
                    isDark
                      ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30'
                      : 'bg-emerald-100 text-emerald-800 border-emerald-200'
                  }`}
                >
                  {currentCards.length} {currentCards.length === 1 ? 'Item' : 'Items'}
                </span>
              </div>
              <p className={`text-sm mt-1.5 ${isDark ? 'text-gray-400' : 'text-slate-600'}`}>
                {currentFolderCard?.subtitle ||
                  'Access curated examination portals, study materials, sub folders, and academic links.'}
              </p>
            </div>

            {/* Developer Mode Action, Explorer Mode Toggle, & Cloud Sync Indicator */}
            <div className="flex items-center gap-2 self-end sm:self-auto flex-wrap justify-end">
              {/* Windows 11 File Explorer View Toggle Button (For Both Admin and Students/Users) */}
              <button
                id="toggle-windows-file-explorer-btn"
                onClick={handleToggleExplorerMode}
                className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-full border transition shadow-sm ${
                  isDark
                    ? 'bg-blue-600/30 hover:bg-blue-600 text-blue-300 hover:text-white border-blue-500/50'
                    : 'bg-blue-50 hover:bg-blue-600 text-blue-700 hover:text-white border-blue-300'
                }`}
                title="Switch to Windows 11 File Explorer Full Screen Mode"
              >
                <Monitor className="w-3.5 h-3.5 text-blue-400" />
                <span>File Explorer View</span>
              </button>

              {/* Universal Cloud Sync Badge */}
              <div
                className={`flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-full border transition ${
                  syncStatus === 'synced'
                    ? isDark
                      ? 'bg-emerald-950/40 border-emerald-800/60 text-emerald-400'
                      : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                    : syncStatus === 'syncing'
                    ? isDark
                      ? 'bg-blue-950/40 border-blue-800/60 text-blue-400'
                      : 'bg-blue-50 border-blue-200 text-blue-700'
                    : isDark
                    ? 'bg-gray-800 border-gray-700 text-gray-400'
                    : 'bg-slate-100 border-slate-300 text-slate-600'
                }`}
                title="Real-time Universal Cloud Database Synchronization across all devices"
              >
                {syncStatus === 'syncing' ? (
                  <RefreshCw className="w-3 h-3 animate-spin text-blue-500" />
                ) : (
                  <Cloud className="w-3 h-3 text-emerald-500" />
                )}
                <span>
                  {syncStatus === 'syncing'
                    ? 'Syncing to Cloud...'
                    : syncStatus === 'synced'
                    ? 'Universal Sync Active'
                    : 'Cloud Connected'}
                </span>
              </div>

              {isDeveloperMode ? (
                <div
                  className={`flex items-center gap-2 border rounded-full px-3 py-1.5 shadow-sm ${
                    isDark
                      ? 'bg-emerald-950/60 border-emerald-500/50 text-emerald-300'
                      : 'bg-emerald-50 border-emerald-300 text-emerald-800'
                  }`}
                >
                  <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 animate-pulse" />
                  <span className="text-xs font-semibold">Developer Mode Active</span>
                  <button
                    id="open-admin-panel-btn"
                    onClick={() => setShowAdminPanel(!showAdminPanel)}
                    className={`ml-2 px-2.5 py-1 text-xs text-white font-medium rounded-full transition shadow-sm ${
                      isDark
                        ? 'bg-emerald-600 hover:bg-emerald-500'
                        : 'bg-emerald-700 hover:bg-emerald-800'
                    }`}
                    title="Open Admin Control Panel"
                  >
                    <Settings className="w-3.5 h-3.5 inline mr-1" />
                    Admin Panel
                  </button>
                  <button
                    id="lock-developer-mode-btn"
                    onClick={handleLogoutDeveloper}
                    className="p-1 hover:text-red-500 text-gray-400 transition"
                    title="Lock Developer Mode"
                  >
                    <Lock className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <button
                  id="developer-panel-auth-trigger-btn"
                  onClick={handleOpenDeveloperAuth}
                  className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-full border transition ${
                    isDark
                      ? 'bg-gray-800 hover:bg-gray-700 text-gray-300 hover:text-white border-gray-700'
                      : 'bg-slate-100 hover:bg-slate-200 text-slate-700 hover:text-slate-900 border-slate-300'
                  }`}
                  title="Developer Access to edit cards, sub folders, and resources"
                >
                  <Lock className={`w-3.5 h-3.5 ${isDark ? 'text-emerald-400' : 'text-emerald-600'}`} />
                  <span>Developer Panel</span>
                </button>
              )}
            </div>
          </div>

      {/* Developer Quick Action Bar */}
      {isDeveloperMode && (
        <div
          className={`mt-4 p-4 rounded-xl border flex flex-col lg:flex-row items-start lg:items-center justify-between gap-3 text-xs ${
            isDark
              ? 'bg-emerald-950/40 border-emerald-800/60 text-emerald-200'
              : 'bg-emerald-50 border-emerald-200 text-emerald-900'
          }`}
        >
          <div className="flex items-center gap-2">
            <Unlock className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>
              <strong>Developer Mode Enabled</strong> in{' '}
              <span className="font-bold underline">{currentFolderCard?.title || 'Archives Home'}</span>
              : Files upload directly to Google Drive.
            </span>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => setDriveSettingsTab('drive')}
              className={`px-3 py-1.5 font-semibold rounded-lg border transition flex items-center gap-1.5 ${
                driveConfig?.driveEmail
                  ? isDark
                    ? 'bg-blue-950/50 border-blue-500/40 text-blue-300 hover:bg-blue-900/60'
                    : 'bg-blue-50 border-blue-300 text-blue-800 hover:bg-blue-100'
                  : isDark
                  ? 'bg-amber-950/50 border-amber-500/40 text-amber-300 hover:bg-amber-900/60'
                  : 'bg-amber-50 border-amber-300 text-amber-800 hover:bg-amber-100'
              }`}
              title="Connect, change, or remove Google Drive Gmail account"
            >
              <HardDrive className="w-3.5 h-3.5" />
              <span>
                {driveConfig?.driveEmail
                  ? `Drive: ${driveConfig.driveEmail}${hasDriveToken ? '' : ' (Saved)'}`
                  : 'Connect Drive Gmail'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setShowDriveUploadModal(true)}
              className={`px-3 py-1.5 text-white font-semibold rounded-lg shadow-sm transition flex items-center gap-1.5 ${
                isDark ? 'bg-blue-600 hover:bg-blue-500' : 'bg-blue-700 hover:bg-blue-800'
              }`}
              title="Upload multiple files of any type directly to Google Drive"
            >
              <CloudUpload className="w-3.5 h-3.5" />
              <span>Upload Multiple Files (Drive)</span>
            </button>

            <button
              type="button"
              onClick={() => setDriveSettingsTab('access')}
              className={`px-3 py-1.5 font-semibold rounded-lg border transition flex items-center gap-1.5 ${
                isDark
                  ? 'bg-amber-950/40 hover:bg-amber-900/50 border-amber-500/40 text-amber-300'
                  : 'bg-amber-50 hover:bg-amber-100 border-amber-300 text-amber-900'
              }`}
              title="Manage Gmails allowed to view Secured items"
            >
              <Users className="w-3.5 h-3.5" />
              <span>Approved Gmails ({driveConfig?.approvedEmails?.length || 0})</span>
            </button>

            {legacyFirebaseItems.length > 0 && (
              <button
                type="button"
                onClick={() => setShowMigrationModal(true)}
                className="px-3 py-1.5 font-semibold rounded-lg bg-amber-600 hover:bg-amber-500 text-white shadow-sm transition flex items-center gap-1.5"
                title="Temporary tool: Transfer existing Firebase Archive files to Google Drive"
              >
                <Database className="w-3.5 h-3.5" />
                <span>Transfer {legacyFirebaseItems.length} Firebase Files to Drive</span>
              </button>
            )}

            <button
              id="quick-add-new-card-btn"
              onClick={handleOpenAdd}
              className={`px-3 py-1.5 text-white font-semibold rounded-lg shadow-sm transition flex items-center gap-1 ${
                isDark
                  ? 'bg-emerald-600 hover:bg-emerald-500'
                  : 'bg-emerald-700 hover:bg-emerald-800'
              }`}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Button / Sub Folder</span>
            </button>
            <button
              id="toggle-admin-management-tray-btn"
              onClick={() => setShowAdminPanel(!showAdminPanel)}
              className={`px-3 py-1.5 rounded-lg border transition ${
                isDark
                  ? 'bg-gray-800 hover:bg-gray-700 border-gray-700 text-gray-200'
                  : 'bg-white hover:bg-slate-50 border-slate-300 text-slate-800'
              }`}
            >
              {showAdminPanel ? 'Hide Management Table' : 'Manage Page Buttons'}
            </button>
          </div>
        </div>
      )}

      {/* Admin Panel Details Table (Collapsible) */}
      {isDeveloperMode && showAdminPanel && (
        <div
          id="developer-management-table-container"
          className={`mt-6 rounded-2xl border p-5 shadow-xl transition-colors ${
            isDark
              ? 'bg-gray-800/80 border-gray-700 text-white'
              : 'bg-white border-slate-200 text-slate-900'
          }`}
        >
          <div className="flex items-center justify-between pb-4 border-b border-gray-700/50 dark:border-gray-700">
            <div>
              <h3 className="font-bold text-base flex items-center gap-2">
                <Settings className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                Button & Sub Folder Configuration ({currentFolderCard?.title || 'Root Level'})
              </h3>
              <p className={`text-xs ${isDark ? 'text-gray-400' : 'text-slate-500'}`}>
                Reorder, update titles, create sub folders, paste custom HTML, or delete buttons.
              </p>
            </div>
            <div className="flex items-center gap-2">
              {folderPath.length === 0 && (
                <button
                  onClick={handleResetDefaults}
                  className={`px-2.5 py-1 text-xs rounded border transition flex items-center gap-1 ${
                    isDark
                      ? 'border-gray-700 text-gray-400 hover:text-white hover:bg-gray-700'
                      : 'border-slate-300 text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                  }`}
                  title="Reset to default BCS & SSC cards"
                >
                  <RotateCcw className="w-3 h-3" />
                  Reset Defaults
                </button>
              )}
              <button
                onClick={handleOpenAdd}
                className={`px-3 py-1 text-xs text-white font-semibold rounded shadow-sm transition flex items-center gap-1 ${
                  isDark
                    ? 'bg-emerald-600 hover:bg-emerald-500'
                    : 'bg-emerald-700 hover:bg-emerald-800'
                }`}
              >
                <Plus className="w-3.5 h-3.5" />
                Add Item
              </button>
            </div>
          </div>

          <div className="overflow-x-auto mt-4">
            <table className="w-full text-left text-xs">
              <thead>
                <tr
                  className={`border-b ${
                    isDark
                      ? 'border-gray-700 text-gray-400'
                      : 'border-slate-200 text-slate-500 bg-slate-50'
                  }`}
                >
                  <th className="py-2.5 px-3 font-semibold">Order</th>
                  <th className="py-2.5 px-3 font-semibold">Title</th>
                  <th className="py-2.5 px-3 font-semibold">Button Type</th>
                  <th className="py-2.5 px-3 font-semibold">Destination / Sub items</th>
                  <th className="py-2.5 px-3 font-semibold">Theme</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${isDark ? 'divide-gray-700/50' : 'divide-slate-200'}`}>
                {currentCards.map((c, idx) => {
                  const isFolder = c.targetType === 'folder';
                  const isHtml = c.targetType === 'html' || c.targetType === 'file' || Boolean(c.htmlContent) || Boolean(c.driveFileId);
                  const rowSecured = isCardOrPathSecured(c, folderPath, rootCards);
                  return (
                    <tr
                      key={c.id}
                      className={`transition ${
                        isDark ? 'hover:bg-gray-700/30' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="py-2.5 px-3 font-mono">
                        <div className="flex items-center gap-1">
                          <button
                            disabled={idx === 0}
                            onClick={() => handleMoveCard(idx, 'up')}
                            className="p-1 rounded hover:bg-gray-600/30 disabled:opacity-30"
                            title="Move up"
                          >
                            <ArrowUp className="w-3 h-3" />
                          </button>
                          <button
                            disabled={idx === currentCards.length - 1}
                            onClick={() => handleMoveCard(idx, 'down')}
                            className="p-1 rounded hover:bg-gray-600/30 disabled:opacity-30"
                            title="Move down"
                          >
                            <ArrowDown className="w-3 h-3" />
                          </button>
                          <span className="ml-1 text-gray-500 font-bold">#{idx + 1}</span>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-bold">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {isFolder ? (
                            <Folder className="w-4 h-4 text-amber-500 shrink-0" />
                          ) : isHtml ? (
                            <FileCode className="w-4 h-4 text-purple-400 shrink-0" />
                          ) : (
                            <Globe className="w-4 h-4 text-blue-400 shrink-0" />
                          )}
                          <span>{c.title}</span>
                          {rowSecured && (
                            <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-400 border border-amber-500/30">
                              <Lock className="w-2.5 h-2.5" /> Secured
                            </span>
                          )}
                          {c.driveFileId && (
                            <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-400 border border-blue-500/30">
                              <Cloud className="w-2.5 h-2.5" /> Drive
                            </span>
                          )}
                          {c.badgeText && (
                            <span
                              className={`text-[10px] px-1.5 py-0.2 rounded border ${
                                isDark
                                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                                  : 'bg-emerald-100 text-emerald-800 border-emerald-200'
                              }`}
                            >
                              {c.badgeText}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        {isFolder ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-500/20 text-amber-400 border border-amber-500/30">
                            <FolderTree className="w-3 h-3" /> Sub Folder
                          </span>
                        ) : isHtml ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-purple-500/20 text-purple-300 border border-purple-500/30">
                            {c.fileName ? (
                              <>
                                <Upload className="w-3 h-3" /> File
                              </>
                            ) : (
                              <>
                                <Code2 className="w-3 h-3" /> HTML Code
                              </>
                            )}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-blue-500/20 text-blue-300 border border-blue-500/30">
                            <Globe className="w-3 h-3" /> Web Link
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 max-w-xs truncate font-mono text-[11px]">
                        {isFolder ? (
                          <button
                            onClick={() => handleCardClick(c)}
                            className="hover:underline flex items-center gap-1 text-amber-400 font-semibold"
                          >
                            <FolderOpen className="w-3 h-3 shrink-0" />
                            <span>Open folder ({c.children?.length || 0} sub-buttons)</span>
                          </button>
                        ) : isHtml ? (
                          <button
                            onClick={() => handleCardClick(c)}
                            className="hover:underline flex items-center gap-1 text-purple-400"
                          >
                            <FileCode className="w-3 h-3 shrink-0" />
                            <span className="truncate">
                              {c.fileName ? `File: ${c.fileName}` : 'Embedded HTML Document'}
                            </span>
                          </button>
                        ) : (
                          <a
                            href={c.link}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={`hover:underline flex items-center gap-1 ${
                              isDark ? 'text-emerald-400' : 'text-emerald-700'
                            }`}
                          >
                            <span className="truncate">{c.link}</span>
                            <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                          </a>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="capitalize px-2 py-0.5 rounded text-[10px] font-semibold bg-gray-700/50 dark:bg-gray-700 text-gray-300 border border-gray-600">
                          {c.colorTheme || 'emerald'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          {isFolder && (
                            <button
                              onClick={() => handleCardClick(c)}
                              className={`p-1.5 rounded transition ${
                                isDark
                                  ? 'hover:bg-amber-500/20 text-amber-400 hover:text-amber-300'
                                  : 'hover:bg-amber-50 text-amber-700'
                              }`}
                              title="Enter Sub Folder"
                            >
                              <FolderOpen className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleToggleCardSecured(c)}
                            className={`p-1.5 rounded transition ${
                              c.isSecured
                                ? 'bg-amber-500/20 text-amber-400 hover:bg-amber-500/30'
                                : isDark
                                ? 'hover:bg-gray-700 text-gray-400 hover:text-amber-300'
                                : 'hover:bg-slate-100 text-slate-500 hover:text-amber-700'
                            }`}
                            title={c.isSecured ? 'Secured (Click to make Public)' : 'Public (Click to mark Secured)'}
                          >
                            {c.isSecured ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => setMovingCard(c)}
                            className={`p-1.5 rounded transition ${
                              isDark
                                ? 'hover:bg-blue-500/20 text-blue-400'
                                : 'hover:bg-blue-50 text-blue-700'
                            }`}
                            title="Move to another folder"
                          >
                            <FolderInput className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCopyCardAction(c)}
                            className={`p-1.5 rounded transition ${
                              isDark
                                ? 'hover:bg-gray-700 text-gray-300 hover:text-white'
                                : 'hover:bg-slate-100 text-slate-700'
                            }`}
                            title="Duplicate / Copy item"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => handleCopyCardUrl(c, e)}
                            className={`p-1.5 rounded transition ${
                              copiedId === c.id
                                ? 'bg-emerald-600 text-white'
                                : isDark
                                ? 'hover:bg-gray-700 text-gray-300 hover:text-white'
                                : 'hover:bg-slate-100 text-slate-700'
                            }`}
                            title={`Copy shareable link for ${c.title}`}
                          >
                            {copiedId === c.id ? (
                              <Check className="w-3.5 h-3.5 text-white" />
                            ) : (
                              <Share2 className="w-3.5 h-3.5 text-emerald-500" />
                            )}
                          </button>
                          <button
                            onClick={() => handleOpenEdit(c)}
                            className={`p-1.5 rounded transition ${
                              isDark
                                ? 'hover:bg-emerald-500/20 text-emerald-400 hover:text-emerald-300'
                                : 'hover:bg-emerald-50 text-emerald-700'
                            }`}
                            title="Edit item"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => handleDeleteCard(c.id)}
                            className="p-1.5 rounded hover:bg-red-500/20 text-red-400 hover:text-red-300 transition"
                            title="Delete item"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Main View: Standard Card Grid (when not in explorer mode) */}
      {currentCards.length === 0 ? (
        <div
          className={`mt-10 p-12 rounded-3xl border-2 border-dashed text-center flex flex-col items-center justify-center gap-4 ${
            isDark ? 'border-gray-800 bg-gray-900/40 text-gray-400' : 'border-slate-300 bg-slate-50 text-slate-600'
          }`}
        >
          <FolderPlus className="w-12 h-12 text-emerald-500/60" />
          <div>
            <h3 className="font-bold text-lg text-slate-800 dark:text-white">This sub folder is currently empty</h3>
            <p className="text-xs mt-1 max-w-sm">
              Use Developer Mode to add buttons, upload HTML documents, web links, or create deeper nested sub folders.
            </p>
          </div>
          {isDeveloperMode ? (
            <button
              onClick={handleOpenAdd}
              className="mt-2 px-5 py-2.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl shadow transition flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>Add First Button in this Folder</span>
            </button>
          ) : (
            <button
              onClick={handleOpenDeveloperAuth}
              className="mt-2 px-4 py-2 text-xs font-medium bg-gray-800 hover:bg-gray-700 text-gray-300 rounded-xl border border-gray-700 transition flex items-center gap-1.5"
            >
              <Lock className="w-3.5 h-3.5 text-emerald-400" />
              <span>Login to Developer Panel to Add Content</span>
            </button>
          )}
        </div>
      ) : (
        <div id="archives-cards-grid" className="grid grid-cols-1 md:grid-cols-2 gap-6 mt-8">
          {currentCards.map((card) => {
            const themeStyle =
              THEME_STYLES[card.colorTheme || 'emerald'] || THEME_STYLES.emerald;
            const styles = isDark ? themeStyle.dark : themeStyle.light;
            const isFolder = card.targetType === 'folder';
            const isHtml = card.targetType === 'html' || card.targetType === 'file' || Boolean(card.htmlContent);

            const renderIcon = () => {
              switch (card.iconName) {
                case 'Folder':
                  return <Folder className="w-7 h-7" />;
                case 'FolderTree':
                  return <FolderTree className="w-7 h-7" />;
                case 'GraduationCap':
                  return <GraduationCap className="w-7 h-7" />;
                case 'BookOpen':
                  return <BookOpen className="w-7 h-7" />;
                case 'Award':
                  return <Award className="w-7 h-7" />;
                case 'Briefcase':
                  return <Briefcase className="w-7 h-7" />;
                case 'FileText':
                  return <FileText className="w-7 h-7" />;
                case 'Sparkles':
                  return <Sparkles className="w-7 h-7" />;
                case 'Layers':
                  return <Layers className="w-7 h-7" />;
                case 'Compass':
                  return <Compass className="w-7 h-7" />;
                case 'Globe':
                  return <Globe className="w-7 h-7" />;
                default:
                  return isFolder ? <Folder className="w-7 h-7" /> : <Briefcase className="w-7 h-7" />;
              }
            };

            const isHighlighted = highlightedCardId === card.id;
            const isCardSecured = isCardOrPathSecured(card, folderPath, rootCards);
            const isCardDrive = Boolean(card.driveFileId);
            const canViewerOpen = isUserAuthorizedForCard(
              card,
              folderPath,
              rootCards,
              user?.email,
              isDeveloperMode,
              driveConfig
            );

            return (
              <div
                key={card.id}
                id={`archive-card-${card.id}`}
                className={`group relative rounded-2xl border p-6 sm:p-7 shadow-sm transition-all duration-300 hover:shadow-xl hover:-translate-y-1 bg-gradient-to-br ${
                  styles.bg
                } ${styles.border} ${styles.hoverBorder} ${
                  isHighlighted ? 'ring-4 ring-emerald-500 ring-offset-2 ring-offset-slate-900 shadow-xl' : ''
                }`}
              >
                {/* Developer Inline Edit Trigger on the card */}
                {isDeveloperMode && (
                  <div className="absolute top-3.5 right-3.5 flex items-center gap-1 z-20">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleToggleCardSecured(card);
                      }}
                      className={`p-1.5 rounded-lg border backdrop-blur-md shadow transition ${
                        card.isSecured
                          ? 'bg-amber-600 text-white border-amber-500'
                          : isDark
                          ? 'bg-gray-900/90 text-gray-300 hover:bg-amber-600 hover:text-white border-gray-700'
                          : 'bg-white/90 text-slate-600 hover:bg-amber-600 hover:text-white border-slate-300'
                      }`}
                      title={card.isSecured ? 'Secured (Click to make Public)' : 'Mark as Secured'}
                    >
                      {card.isSecured ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setMovingCard(card);
                      }}
                      className={`p-1.5 rounded-lg border backdrop-blur-md shadow transition ${
                        isDark
                          ? 'bg-gray-900/90 text-blue-400 hover:bg-blue-600 hover:text-white border-gray-700'
                          : 'bg-white/90 text-blue-700 hover:bg-blue-600 hover:text-white border-slate-300'
                      }`}
                      title="Move to another folder"
                    >
                      <FolderInput className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleCopyCardAction(card);
                      }}
                      className={`p-1.5 rounded-lg border backdrop-blur-md shadow transition ${
                        isDark
                          ? 'bg-gray-900/90 text-gray-300 hover:bg-gray-700 hover:text-white border-gray-700'
                          : 'bg-white/90 text-slate-700 hover:bg-slate-200 border-slate-300'
                      }`}
                      title="Duplicate / Copy card"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleOpenEdit(card);
                      }}
                      className={`p-1.5 rounded-lg border backdrop-blur-md shadow transition ${
                        isDark
                          ? 'bg-gray-900/90 text-emerald-400 hover:bg-emerald-600 hover:text-white border-gray-700'
                          : 'bg-white/90 text-emerald-700 hover:bg-emerald-600 hover:text-white border-slate-300'
                      }`}
                      title="Edit this card"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteCard(card.id);
                      }}
                      className={`p-1.5 rounded-lg border backdrop-blur-md shadow transition ${
                        isDark
                          ? 'bg-gray-900/90 text-red-400 hover:bg-red-600 hover:text-white border-gray-700'
                          : 'bg-white/90 text-red-600 hover:bg-red-600 hover:text-white border-slate-300'
                      }`}
                      title="Delete this card"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {/* Card Header Content */}
                <div className="flex items-start gap-4">
                  <div
                    className={`p-3.5 rounded-xl border flex items-center justify-center shrink-0 transition-transform group-hover:scale-105 shadow-sm relative ${
                      styles.iconBg
                    } ${styles.iconColor} ${styles.border}`}
                  >
                    {renderIcon()}
                    {isCardSecured && (
                      <span
                        className="absolute -bottom-1.5 -right-1.5 p-1 rounded-full bg-amber-500 text-white shadow"
                        title="Secured Resource"
                      >
                        <Lock className="w-2.5 h-2.5" />
                      </span>
                    )}
                  </div>

                  <div className="flex-1 pr-24 sm:pr-28">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3
                        className={`text-xl sm:text-2xl font-bold tracking-tight transition-colors ${
                          styles.titleColor
                        } ${styles.titleHover}`}
                      >
                        {card.title}
                      </h3>
                      {isCardSecured && (
                        <span
                          className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                            isDark
                              ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                              : 'bg-amber-100 text-amber-800 border-amber-300'
                          }`}
                        >
                          <Lock className="w-2.5 h-2.5" />
                          <span>Secured</span>
                        </span>
                      )}
                      {isCardDrive && (
                        <span
                          className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                            isDark
                              ? 'bg-blue-500/15 text-blue-300 border-blue-500/30'
                              : 'bg-blue-50 text-blue-700 border-blue-200'
                          }`}
                        >
                          <Cloud className="w-2.5 h-2.5" />
                          <span>Drive</span>
                        </span>
                      )}
                      {card.badgeText && card.badgeText !== 'Secured' && (
                        <span
                          className={`text-xs font-semibold px-2.5 py-0.5 rounded-full border ${styles.badgeBg} ${styles.badgeText}`}
                        >
                          {card.badgeText}
                        </span>
                      )}
                      {isFolder && (
                        <span
                          className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                            isDark
                              ? 'bg-amber-500/20 text-amber-300 border-amber-500/30'
                              : 'bg-amber-100 text-amber-800 border-amber-200'
                          }`}
                        >
                          Sub Folder ({card.children?.length || 0})
                        </span>
                      )}
                      {!isFolder && isHtml && (
                        <span
                          className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                            isDark
                              ? 'bg-purple-500/20 text-purple-300 border-purple-500/30'
                              : 'bg-purple-100 text-purple-800 border-purple-200'
                          }`}
                        >
                          {card.fileName ? 'HTML File' : 'HTML Document'}
                        </span>
                      )}
                    </div>

                    <p
                      className={`text-xs sm:text-sm mt-1.5 leading-relaxed ${
                        isDark ? 'text-gray-300/90' : 'text-slate-600'
                      }`}
                    >
                      {card.subtitle}
                    </p>
                  </div>
                </div>

                {/* Card Bottom / Action Button */}
                <div className="mt-6 pt-4 border-t border-gray-700/40 dark:border-gray-800 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-1.5 text-[11px] text-gray-500 dark:text-gray-400">
                    {isCardSecured && !canViewerOpen ? (
                      <>
                        <Lock className="w-3.5 h-3.5 text-amber-500" />
                        <span>Protected • Approved Gmail required</span>
                      </>
                    ) : isFolder ? (
                      <>
                        <FolderTree className="w-3.5 h-3.5 text-amber-500" />
                        <span>Contains {card.children?.length || 0} sub-buttons</span>
                      </>
                    ) : isCardDrive ? (
                      <>
                        <Cloud className="w-3.5 h-3.5 text-blue-400" />
                        <span className="truncate max-w-[180px]">
                          {card.fileName || 'Google Drive file'}
                        </span>
                      </>
                    ) : isHtml ? (
                      <>
                        <FileCode className="w-3.5 h-3.5 text-purple-400" />
                        <span>{card.fileName ? card.fileName : 'Interactive HTML view'}</span>
                      </>
                    ) : (
                      <>
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>{card.openInNewTab ? 'Opens in new tab' : 'Opens in same tab'}</span>
                      </>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={(e) => handleCopyCardUrl(card, e)}
                      className={`px-3 py-2 text-xs font-semibold rounded-xl border shadow-sm transition-all flex items-center gap-1.5 ${
                        copiedId === card.id
                          ? 'bg-emerald-600 text-white border-emerald-500 shadow-md'
                          : isDark
                          ? 'bg-gray-800 hover:bg-gray-700 text-gray-300 hover:text-white border-gray-700'
                          : 'bg-white hover:bg-slate-100 text-slate-700 hover:text-slate-900 border-slate-300'
                      }`}
                      title={`Copy shareable URL for ${card.title}`}
                    >
                      {copiedId === card.id ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-white" />
                          <span>Copied!</span>
                        </>
                      ) : (
                        <>
                          <Share2 className="w-3.5 h-3.5 text-emerald-500" />
                          <span className="hidden sm:inline">Share</span>
                        </>
                      )}
                    </button>

                    <button
                      onClick={() => handleCardClick(card)}
                      className={`px-4 sm:px-5 py-2 text-xs sm:text-sm font-semibold rounded-xl border shadow-sm transition-all duration-200 flex items-center gap-2 ${
                        styles.buttonBg
                      } ${styles.buttonHover}`}
                    >
                      {isCardSecured && !canViewerOpen ? (
                        <>
                          <Lock className="w-3.5 h-3.5 text-amber-400" />
                          <span>Sign in to View</span>
                        </>
                      ) : (
                        <>
                          <span>{isFolder ? `Open ${card.title} Folder` : `Open ${card.title}`}</span>
                          {isFolder ? (
                            <ChevronRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
                          ) : isHtml ? (
                            <Eye className="w-3.5 h-3.5 group-hover:scale-110 transition-transform" />
                          ) : (
                            <ExternalLink className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
                          )}
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
        </>
      )}

      {/* Independent Full-Window Standalone File Viewer (with View-Only protection for Secured non-admin viewers) */}
      {independentWindowCard && (() => {
        const viewerIsSecured = isCardOrPathSecured(
          independentWindowCard,
          independentFolderPath,
          rootCards
        );
        const viewerIsViewOnly =
          viewerIsSecured &&
          !isDeveloperMode &&
          !isSuperAdmin &&
          !(
            driveConfig?.driveEmail &&
            user?.email?.toLowerCase() === driveConfig.driveEmail.toLowerCase()
          );
        const driveId =
          independentWindowCard.driveFileId ||
          (independentWindowCard.link ? extractDriveIdFromUrl(independentWindowCard.link) : null);

        return (
          <div
            id="independent-file-window"
            onContextMenu={viewerIsViewOnly ? (e) => e.preventDefault() : undefined}
            onCopy={viewerIsViewOnly ? (e) => e.preventDefault() : undefined}
            className={`fixed inset-0 w-screen h-screen z-[999999] bg-slate-950 flex flex-col overflow-hidden m-0 p-0 animate-in fade-in duration-150 ${
              viewerIsViewOnly ? 'select-none' : 'select-text'
            }`}
          >
            {/* Top Control Bar */}
            <div className="flex items-center justify-between px-3 sm:px-5 py-2.5 bg-slate-900 text-white border-b border-slate-800 shadow-md select-none shrink-0 z-20">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  onClick={handleBackToArchives}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-gray-200 hover:text-white text-xs font-semibold flex items-center gap-1.5 transition border border-slate-700 shadow-sm shrink-0"
                  title="Browse folder in Archives"
                >
                  <ArrowLeft className="w-3.5 h-3.5 text-emerald-400" />
                  <span className="hidden sm:inline">Browse Folder in Archives</span>
                  <span className="sm:hidden">Archives</span>
                </button>

                <div className="h-4 w-px bg-slate-700 hidden sm:block" />

                <div className="flex items-center gap-2 truncate min-w-0">
                  {independentWindowCard.targetType === 'folder' ? (
                    <FolderOpen className="w-4 h-4 text-amber-400 shrink-0" />
                  ) : independentWindowCard.fileName?.endsWith('.pdf') || independentWindowCard.fileType?.includes('pdf') ? (
                    <FileText className="w-4 h-4 text-rose-400 shrink-0" />
                  ) : independentWindowCard.htmlContent || independentWindowCard.targetType === 'html' || independentWindowCard.fileName?.endsWith('.html') ? (
                    <FileCode className="w-4 h-4 text-emerald-400 shrink-0" />
                  ) : independentWindowCard.fileType?.startsWith('image/') || /\.(png|jpe?g|gif|webp|svg)$/i.test(independentWindowCard.fileName || '') ? (
                    <ImageIcon className="w-4 h-4 text-purple-400 shrink-0" />
                  ) : (
                    <FileText className="w-4 h-4 text-blue-400 shrink-0" />
                  )}
                  <span className="font-bold text-xs sm:text-sm text-white truncate">
                    {independentWindowCard.title}
                  </span>
                  {independentWindowCard.fileName && !viewerIsViewOnly && (
                    <span className="text-[11px] text-gray-400 font-mono hidden md:inline truncate">
                      ({independentWindowCard.fileName})
                    </span>
                  )}
                  {viewerIsViewOnly && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40 shrink-0">
                      <Lock className="w-3 h-3" />
                      <span>View-Only Protected</span>
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {!viewerIsViewOnly && (
                  <>
                    <button
                      onClick={(e) => handleCopyCardUrl(independentWindowCard, e)}
                      className="px-3 py-1.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg flex items-center gap-1.5 transition shadow-sm"
                      title="Copy shareable link"
                    >
                      {copiedId === independentWindowCard.id ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Share2 className="w-3.5 h-3.5" />
                      )}
                      <span className="hidden sm:inline">
                        {copiedId === independentWindowCard.id ? 'Copied!' : 'Copy Share Link'}
                      </span>
                    </button>

                    <button
                      onClick={() => handleOpenInNewWindow(independentWindowCard)}
                      className="px-3 py-1.5 text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-gray-200 hover:text-white border border-slate-700 rounded-lg flex items-center gap-1.5 transition"
                      title="Open in an independent new browser window or tab"
                    >
                      <ExternalLink className="w-3.5 h-3.5 text-emerald-400" />
                      <span className="hidden sm:inline">Open in New Window</span>
                    </button>

                    {(independentWindowCard.driveFileId || independentWindowCard.fileData || independentWindowCard.htmlContent) && (
                      <button
                        onClick={() => handleDownloadFile(independentWindowCard)}
                        className="px-3 py-1.5 text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-gray-200 hover:text-white border border-slate-700 rounded-lg flex items-center gap-1.5 transition hidden md:flex"
                        title="Download File"
                      >
                        <Download className="w-3.5 h-3.5 text-blue-400" />
                        <span>Download</span>
                      </button>
                    )}
                  </>
                )}

                <button
                  onClick={handleBackToArchives}
                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-red-600 text-gray-400 hover:text-white border border-slate-700 transition"
                  title="Close Window"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {viewerIsViewOnly && (
              <div className="px-4 py-1.5 bg-amber-950/70 border-b border-amber-700/40 text-amber-200 text-[11px] flex items-center justify-between gap-2 shrink-0 select-none">
                <span className="flex items-center gap-1.5">
                  <Shield className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span>
                    Signed in as <strong>{user?.email}</strong> — Strictly View-Only (copying &amp; downloading disabled).
                  </span>
                </span>
              </div>
            )}

            {/* Full Screen Independent Document Body */}
            <div className="flex-1 w-full h-full bg-slate-900 relative overflow-hidden flex flex-col">
              {(() => {
                const card = independentWindowCard;
                if (isLoadingFileContent && !driveId && !card.fileData && !card.htmlContent) {
                  return (
                    <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center bg-slate-950 text-white">
                      <Loader2 className="w-10 h-10 text-emerald-400 animate-spin mb-4" />
                      <h3 className="text-lg font-bold">Loading {card.fileName || card.title}...</h3>
                      <p className="text-xs text-gray-400 mt-1">Preparing independent window view...</p>
                    </div>
                  );
                }

                // 1. Google Drive Embedded Preview (Secured View-Only or Any Drive File)
                if (driveId) {
                  if (!viewerIsViewOnly && !viewerIsSecured && isHtmlCard(card)) {
                    return (
                      <iframe
                        title={card.title}
                        src={`/api/drive/public-file/${encodeURIComponent(driveId)}`}
                        sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-downloads allow-modals"
                        className="w-full h-full border-0 m-0 p-0 block bg-white"
                      />
                    );
                  }
                  return (
                    <div className="relative w-full h-full bg-slate-950">
                      <iframe
                        title={card.title}
                        src={getDrivePreviewUrl(driveId)}
                        allow="autoplay"
                        className="w-full h-full border-0 m-0 p-0 block bg-slate-950"
                      />
                      {viewerIsViewOnly && (
                        <div
                          onContextMenu={(e) => e.preventDefault()}
                          className="absolute top-0 right-0 w-16 h-16 z-30 cursor-not-allowed"
                          title="Pop-out & download disabled in View-Only mode"
                        />
                      )}
                    </div>
                  );
                }

                const isHtml =
                  Boolean(card.htmlContent) ||
                  card.targetType === 'html' ||
                  card.fileType?.includes('html') ||
                  card.fileName?.endsWith('.html') ||
                  card.fileName?.endsWith('.htm');

                if (isHtml) {
                  const content = card.htmlContent || card.fileData || '';
                  return (
                    <iframe
                      title={card.title}
                      srcDoc={viewerIsViewOnly ? wrapHtmlViewOnly(content) : content}
                      sandbox={
                        viewerIsViewOnly
                          ? 'allow-scripts allow-forms'
                          : 'allow-scripts allow-same-origin allow-forms allow-popups allow-downloads allow-modals'
                      }
                      className="w-full h-full border-0 m-0 p-0 block bg-white"
                    />
                  );
                }

                const isPdf =
                  card.fileType?.includes('pdf') ||
                  card.fileName?.endsWith('.pdf') ||
                  card.fileData?.startsWith('data:application/pdf');

                if (isPdf && card.fileData) {
                  return (
                    <div className="w-full h-full flex flex-col bg-slate-900">
                      <iframe
                        title={card.title}
                        src={
                          viewerIsViewOnly
                            ? `${card.fileData}#toolbar=0&navpanes=0&scrollbar=1`
                            : card.fileData
                        }
                        className="w-full h-full border-0 block bg-slate-800"
                      />
                    </div>
                  );
                }

                const isImage =
                  card.fileType?.startsWith('image/') ||
                  /\.(png|jpe?g|gif|webp|svg)$/i.test(card.fileName || '') ||
                  card.fileData?.startsWith('data:image/');

                if (isImage && card.fileData) {
                  return (
                    <div className="w-full h-full flex items-center justify-center p-6 bg-slate-950 overflow-auto">
                      <img
                        src={card.fileData}
                        alt={card.title}
                        draggable={!viewerIsViewOnly}
                        onContextMenu={viewerIsViewOnly ? (e) => e.preventDefault() : undefined}
                        className="max-h-full max-w-full object-contain rounded-xl shadow-2xl border border-slate-800"
                      />
                    </div>
                  );
                }

                if (card.link && card.link !== '#') {
                  return (
                    <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center bg-slate-950 text-white">
                      <div className="max-w-md w-full p-8 rounded-2xl bg-slate-900 border border-slate-800 shadow-2xl flex flex-col items-center">
                        <div className="w-16 h-16 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 flex items-center justify-center mb-4">
                          <Globe className="w-8 h-8" />
                        </div>
                        <h3 className="text-xl font-bold mb-2">{card.title}</h3>
                        {card.subtitle && <p className="text-sm text-gray-400 mb-4">{card.subtitle}</p>}
                        {!viewerIsViewOnly && (
                          <>
                            <p className="text-xs font-mono text-emerald-400 mb-6 break-all px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 w-full text-left">
                              {card.link}
                            </p>
                            <button
                              onClick={() => window.open(card.link, '_blank', 'noopener,noreferrer')}
                              className="w-full py-3 px-4 rounded-xl font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition flex items-center justify-center gap-2 shadow-lg"
                            >
                              <ExternalLink className="w-4 h-4" />
                              <span>Open Link in New Window</span>
                            </button>
                          </>
                        )}
                        {viewerIsViewOnly && (
                          <iframe
                            title={card.title}
                            src={card.link}
                            sandbox="allow-scripts allow-forms"
                            className="w-full h-80 rounded-xl border border-slate-700 bg-white mt-2"
                          />
                        )}
                      </div>
                    </div>
                  );
                }

                return (
                  <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center bg-slate-950 text-white">
                    <div className="max-w-md w-full p-8 rounded-2xl bg-slate-900 border border-slate-800 shadow-2xl flex flex-col items-center">
                      <div className="w-16 h-16 rounded-2xl bg-blue-500/10 border border-blue-500/20 text-blue-400 flex items-center justify-center mb-4">
                        <FileText className="w-8 h-8" />
                      </div>
                      <h3 className="text-xl font-bold mb-2">{card.title}</h3>
                      {card.fileName && !viewerIsViewOnly && (
                        <span className="text-xs font-mono text-gray-400 mb-2">
                          {card.fileName}
                        </span>
                      )}
                      {card.subtitle && <p className="text-sm text-gray-400 mb-6">{card.subtitle}</p>}
                      {!viewerIsViewOnly && (
                        <div className="flex gap-3 w-full">
                          {card.fileData && (
                            <button
                              onClick={() => handleDownloadFile(card)}
                              className="flex-1 py-3 px-4 rounded-xl font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition flex items-center justify-center gap-2 shadow-lg"
                            >
                              <Download className="w-4 h-4" />
                              <span>Download</span>
                            </button>
                          )}
                          <button
                            onClick={() => handleOpenInNewWindow(card)}
                            className="flex-1 py-3 px-4 rounded-xl font-semibold bg-slate-800 hover:bg-slate-700 text-gray-200 border border-slate-700 transition flex items-center justify-center gap-2 shadow-sm"
                          >
                            <ExternalLink className="w-4 h-4" />
                            <span>New Window</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>
        );
      })()}

      {/* Developer PIN Authentication Modal */}
      {showAuthModal && (
        <div
          id="developer-auth-modal"
          className="fixed inset-x-0 top-16 bottom-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-in fade-in duration-150"
        >
          <div
            className={`w-full max-w-md rounded-2xl border p-6 shadow-2xl transition-all ${
              isDark
                ? 'bg-gray-900 border-gray-700 text-white'
                : 'bg-white border-slate-200 text-slate-900'
            }`}
          >
            <div className="flex items-center gap-3 pb-4 border-b border-gray-700/60 dark:border-gray-800">
              <div
                className={`p-2.5 rounded-xl ${
                  isDark
                    ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                    : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                }`}
              >
                <Key className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-lg font-bold">Admin Authentication</h3>
                <p className={`text-xs ${isDark ? 'text-gray-400' : 'text-slate-500'}`}>
                  Enter administrator password to access the control panel
                </p>
              </div>
            </div>

            <form onSubmit={handleAuthSubmit} className="space-y-4 mt-5">
              <div>
                <label
                  className={`block text-xs font-semibold uppercase tracking-wider mb-1.5 ${
                    isDark ? 'text-gray-300' : 'text-slate-700'
                  }`}
                >
                  Admin Password
                </label>
                <input
                  id="admin-password-input"
                  type="password"
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value)}
                  placeholder="Enter administrator password"
                  disabled={isAuthenticating}
                  className={`w-full rounded-xl px-4 py-2.5 focus:outline-none text-sm border transition ${
                    isDark
                      ? 'bg-gray-800 border-gray-700 text-white placeholder-gray-500 focus:border-emerald-500'
                      : 'bg-slate-50 border-slate-300 text-slate-900 placeholder-slate-400 focus:border-emerald-600'
                  }`}
                  autoFocus
                />
                {authError && <p className="text-xs text-red-500 mt-1.5 font-medium">{authError}</p>}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowAuthModal(false);
                    setAuthError('');
                    setPinInput('');
                  }}
                  disabled={isAuthenticating}
                  className={`px-4 py-2 text-xs font-medium rounded-lg ${
                    isDark ? 'text-gray-400 hover:text-white' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Cancel
                </button>
                <button
                  id="submit-auth-btn"
                  type="submit"
                  disabled={isAuthenticating || !pinInput.trim()}
                  className={`px-5 py-2 text-xs font-semibold text-white rounded-lg shadow-md transition disabled:opacity-50 ${
                    isDark
                      ? 'bg-emerald-500 hover:bg-emerald-600'
                      : 'bg-emerald-600 hover:bg-emerald-700'
                  }`}
                >
                  {isAuthenticating ? 'Verifying...' : 'Authenticate'}
                </button>
              </div>
              {isSuperAdmin && (
                <div className="mt-4 pt-4 border-t border-gray-700/60 dark:border-gray-800 text-center">
                  <p className={`text-xs mb-2 ${isDark ? 'text-gray-400' : 'text-slate-500'}`}>
                    You are logged in as admin. You can bypass the password.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setIsDeveloperMode(true);
                      sessionStorage.setItem(DEV_AUTH_KEY, 'true');
                      setShowAuthModal(false);
                      setAuthError('');
                      setPinInput('');
                    }}
                    className={`w-full px-4 py-2 text-xs font-semibold rounded-lg border transition ${
                      isDark
                        ? 'bg-gray-800 hover:bg-gray-700 text-emerald-400 border-gray-700'
                        : 'bg-slate-100 hover:bg-slate-200 text-emerald-700 border-slate-300'
                    }`}
                  >
                    Bypass with Admin Email
                  </button>
                </div>
              )}
            </form>
          </div>
        </div>
      )}

      {/* Edit / Add Button Modal with Sub folder, URL, File, HTML Code */}
      {(editingCard || isAddMode) && (
        <div
          id="edit-card-modal"
          className="fixed inset-x-0 top-16 bottom-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/75 backdrop-blur-sm animate-in fade-in duration-150"
        >
          <div
            className={`w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden rounded-2xl border shadow-2xl transition-all ${
              isDark
                ? 'bg-gray-900 border-gray-700 text-white'
                : 'bg-white border-slate-200 text-slate-900'
            }`}
          >
            {/* Fixed Modal Header */}
            <div className="shrink-0 flex items-center justify-between px-6 py-4 border-b border-gray-700/60 dark:border-gray-800">
              <h3 className="text-lg font-bold flex items-center gap-2">
                <Edit3 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                {isAddMode
                  ? `Add New Item to ${currentFolderCard?.title || 'Archives'}`
                  : `Edit "${editingCard?.title}" Card`}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setEditingCard(null);
                  setIsAddMode(false);
                }}
                className="p-1.5 rounded-lg hover:bg-gray-700/40 text-gray-400 hover:text-white transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveCard} className="flex flex-col flex-1 min-h-0 text-xs">
              {/* Scrollable Form Body */}
              <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
                {/* Button Type Choice: Sub folder vs File / HTML / Web Link */}
                <div>
                  <label className="block font-semibold uppercase tracking-wider mb-1.5 text-emerald-600 dark:text-emerald-400">
                    Select Button Type *
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setFormTargetType('folder');
                        if (formIcon === 'Briefcase' || formIcon === 'BookOpen') setFormIcon('Folder');
                      }}
                      className={`py-2 px-3 rounded-xl border flex items-center justify-center gap-2 transition ${
                        formTargetType === 'folder'
                          ? isDark
                            ? 'bg-amber-600 text-white border-amber-500 shadow'
                            : 'bg-amber-600 text-white border-amber-600 shadow'
                          : isDark
                          ? 'bg-gray-800 hover:bg-gray-750 text-gray-300 border-gray-700'
                          : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-300'
                      }`}
                    >
                      <FolderTree className="w-4 h-4 shrink-0" />
                      <span className="font-semibold text-xs">Sub Folder</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setFormTargetType('file')}
                      className={`py-2 px-3 rounded-xl border flex items-center justify-center gap-2 transition ${
                        formTargetType === 'file'
                          ? isDark
                            ? 'bg-emerald-600 text-white border-emerald-500 shadow'
                            : 'bg-emerald-600 text-white border-emerald-600 shadow'
                          : isDark
                          ? 'bg-gray-800 hover:bg-gray-750 text-gray-300 border-gray-700'
                          : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-300'
                      }`}
                    >
                      <Upload className="w-4 h-4 shrink-0" />
                      <span className="font-semibold text-xs">Upload File</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setFormTargetType('html')}
                      className={`py-2 px-3 rounded-xl border flex items-center justify-center gap-2 transition ${
                        formTargetType === 'html'
                          ? isDark
                            ? 'bg-emerald-600 text-white border-emerald-500 shadow'
                            : 'bg-emerald-600 text-white border-emerald-600 shadow'
                          : isDark
                          ? 'bg-gray-800 hover:bg-gray-750 text-gray-300 border-gray-700'
                          : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-300'
                      }`}
                    >
                      <Code2 className="w-4 h-4 shrink-0" />
                      <span className="font-semibold text-xs">Paste HTML</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setFormTargetType('url')}
                      className={`py-2 px-3 rounded-xl border flex items-center justify-center gap-2 transition ${
                        formTargetType === 'url'
                          ? isDark
                            ? 'bg-emerald-600 text-white border-emerald-500 shadow'
                            : 'bg-emerald-600 text-white border-emerald-600 shadow'
                          : isDark
                          ? 'bg-gray-800 hover:bg-gray-750 text-gray-300 border-gray-700'
                          : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-300'
                      }`}
                    >
                      <Globe className="w-4 h-4 shrink-0" />
                      <span className="font-semibold text-xs">Web URL</span>
                    </button>
                  </div>
                </div>

                {/* Wide 2-Column Layout for Core Metadata */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Left Column: Title, Badge, Icon & Theme */}
                  <div className="space-y-3.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block font-semibold uppercase tracking-wider mb-1">
                          {formTargetType === 'folder' ? 'Sub Folder Name *' : 'Card Title / Name *'}
                        </label>
                        <input
                          type="text"
                          required
                          value={formTitle}
                          onChange={(e) => {
                            setFormTitle(e.target.value);
                            if (!isSlugManuallyEdited) {
                              setFormUrlSlug(e.target.value);
                            }
                          }}
                          placeholder={
                            formTargetType === 'folder'
                              ? 'e.g. 45th BCS, HSC 2026'
                              : 'e.g. BCS, SSC, Syllabus, Notes'
                          }
                          className={`w-full rounded-xl px-3 py-2 text-sm border focus:outline-none ${
                            isDark
                              ? 'bg-gray-800 border-gray-700 text-white focus:border-emerald-500'
                              : 'bg-slate-50 border-slate-300 text-slate-900 focus:border-emerald-600'
                          }`}
                        />
                      </div>
                      <div>
                        <label className="block font-semibold uppercase tracking-wider mb-1">
                          Badge Pill (Optional)
                        </label>
                        <input
                          type="text"
                          value={formBadge}
                          onChange={(e) => setFormBadge(e.target.value)}
                          placeholder="e.g. New Folder, Important"
                          className={`w-full rounded-xl px-3 py-2 text-sm border focus:outline-none ${
                            isDark
                              ? 'bg-gray-800 border-gray-700 text-white focus:border-emerald-500'
                              : 'bg-slate-50 border-slate-300 text-slate-900 focus:border-emerald-600'
                          }`}
                        />
                      </div>
                    </div>

                    {/* Subtitle / Description (becomes sub folder description) */}
                    <div>
                      <label className="block font-semibold uppercase tracking-wider mb-1">
                        {formTargetType === 'folder'
                          ? 'Sub Folder Description / Overview'
                          : 'Description / Subtitle'}
                      </label>
                      <textarea
                        rows={2}
                        value={formSubtitle}
                        onChange={(e) => setFormSubtitle(e.target.value)}
                        placeholder={
                          formTargetType === 'folder'
                            ? 'e.g. Complete collection of preliminary tests, written question bank, and viva guide.'
                            : 'e.g. Past Questions, Notes, and Examination Portal'
                        }
                        className={`w-full rounded-xl px-3 py-2 text-sm border focus:outline-none resize-none ${
                          isDark
                            ? 'bg-gray-800 border-gray-700 text-white focus:border-emerald-500'
                            : 'bg-slate-50 border-slate-300 text-slate-900 focus:border-emerald-600'
                        }`}
                      />
                    </div>

                    {/* Icon & Theme Choice */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block font-semibold uppercase tracking-wider mb-1">
                          Select Icon
                        </label>
                        <select
                          value={formIcon}
                          onChange={(e) =>
                            setFormIcon(e.target.value as ArchiveCardButton['iconName'])
                          }
                          className={`w-full rounded-xl px-3 py-2 text-sm border focus:outline-none ${
                            isDark
                              ? 'bg-gray-800 border-gray-700 text-white'
                              : 'bg-slate-50 border-slate-300 text-slate-900'
                          }`}
                        >
                          <option value="Folder">Folder (Sub-Folder)</option>
                          <option value="FolderTree">Folder Tree (Directory)</option>
                          <option value="Briefcase">Briefcase (Jobs / BCS)</option>
                          <option value="GraduationCap">Graduation Cap (Academic)</option>
                          <option value="BookOpen">Book Open (Study Notes)</option>
                          <option value="Award">Award (Certificates)</option>
                          <option value="FileText">File Text (Past Papers / HTML)</option>
                          <option value="Sparkles">Sparkles (Special)</option>
                          <option value="Layers">Layers (Multi-resource)</option>
                          <option value="Compass">Compass (Guidance)</option>
                          <option value="Globe">Globe (International / Web)</option>
                        </select>
                      </div>

                      <div>
                        <label className="block font-semibold uppercase tracking-wider mb-1">
                          Color Accent Theme
                        </label>
                        <select
                          value={formTheme}
                          onChange={(e) =>
                            setFormTheme(e.target.value as ArchiveCardButton['colorTheme'])
                          }
                          className={`w-full rounded-xl px-3 py-2 text-sm border focus:outline-none ${
                            isDark
                              ? 'bg-gray-800 border-gray-700 text-white'
                              : 'bg-slate-50 border-slate-300 text-slate-900'
                          }`}
                        >
                          <option value="emerald">Emerald Green (Official / Govt)</option>
                          <option value="amber">Amber Gold (Sub-folders / Special)</option>
                          <option value="blue">Royal Blue (Education Board)</option>
                          <option value="indigo">Indigo (University)</option>
                          <option value="purple">Purple (Advanced / Research)</option>
                          <option value="rose">Rose Red (Important Notices)</option>
                        </select>
                      </div>
                    </div>
                  </div>

                  {/* Right Column: URL Slug & Shareable Deep Link Field + Open in New Tab */}
                  <div className="space-y-3.5 flex flex-col justify-between">
                    <div
                      className={`p-3.5 rounded-xl border ${
                        isDark ? 'bg-gray-800/60 border-gray-700' : 'bg-slate-50 border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="block font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                          {formTargetType === 'folder'
                            ? 'Folder Name for URL (Share Link) *'
                            : 'File / Button Name for URL (Share Link) *'}
                        </label>
                        <span className="text-[10px] text-gray-400">
                          Custom URL name for sharing
                        </span>
                      </div>
                      <input
                        type="text"
                        value={formUrlSlug}
                        onChange={(e) => {
                          setIsSlugManuallyEdited(true);
                          setFormUrlSlug(e.target.value);
                        }}
                        placeholder={
                          formTargetType === 'folder'
                            ? 'e.g. 45th_bcs or poems'
                            : 'e.g. lecture_notes.pdf or arabic_poetry'
                        }
                        className={`w-full rounded-xl px-3 py-2 text-sm border focus:outline-none font-mono ${
                          isDark
                            ? 'bg-gray-900 border-gray-700 text-emerald-300 focus:border-emerald-500'
                            : 'bg-white border-slate-300 text-emerald-800 focus:border-emerald-600'
                        }`}
                      />

                      {/* Live Shareable URL Preview */}
                      <div
                        className={`mt-2.5 p-2 rounded-lg border flex items-center justify-between gap-2 ${
                          isDark
                            ? 'bg-gray-950/80 border-emerald-500/30 text-emerald-300'
                            : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <Link className="w-4 h-4 text-emerald-500 shrink-0" />
                          <span className="font-mono text-[11px] truncate select-all">
                            {`${typeof window !== 'undefined' && window.location.origin ? window.location.origin : 'https://classcaddy.netlify.app'}/archives.html/${[
                              ...folderPath.map((id) => {
                                const f = findCardDeep(rootCards, id);
                                return f ? getCardSlug(f) : id;
                              }),
                              formUrlSlug.trim()
                                ? sanitizeSlug(formUrlSlug.trim())
                                : sanitizeSlug(formFileName || formTitle || 'file_name'),
                            ].join('/')}`}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const activeHost =
                              typeof window !== 'undefined' && window.location.origin
                                ? window.location.origin
                                : 'https://classcaddy.netlify.app';
                            const urlToCopy = `${activeHost}/archives.html/${[
                              ...folderPath.map((id) => {
                                const f = findCardDeep(rootCards, id);
                                return f ? getCardSlug(f) : id;
                              }),
                              formUrlSlug.trim()
                                ? sanitizeSlug(formUrlSlug.trim())
                                : sanitizeSlug(formFileName || formTitle || 'file_name'),
                            ].join('/')}`;
                            navigator.clipboard.writeText(urlToCopy);
                            setCopiedPreview(true);
                            setTimeout(() => setCopiedPreview(false), 2000);
                          }}
                          className="shrink-0 px-2.5 py-1 rounded-md text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white flex items-center gap-1 transition shadow-sm"
                          title="Copy preview link"
                        >
                          {copiedPreview ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          <span>{copiedPreview ? 'Copied!' : 'Copy'}</span>
                        </button>
                      </div>
                      <p className="text-[10px] text-gray-400 mt-1.5 leading-normal">
                        Write the file name that will be used in the URL. You can copy this link and share it with others to open this {formTargetType === 'folder' ? 'folder' : 'file'} directly.
                      </p>
                    </div>

                    {/* Open In New Tab Checkbox (Only for URL/HTML/File) */}
                    {formTargetType !== 'folder' && (
                      <div
                        className={`p-3 rounded-xl border ${
                          isDark ? 'bg-gray-800/40 border-gray-700/70' : 'bg-slate-50/80 border-slate-200'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            id="form-open-in-new-tab"
                            checked={formOpenInNewTab}
                            onChange={(e) => setFormOpenInNewTab(e.target.checked)}
                            className="rounded text-emerald-600 focus:ring-emerald-500 w-4 h-4"
                          />
                          <label
                            htmlFor="form-open-in-new-tab"
                            className={`text-xs font-semibold cursor-pointer select-none ${
                              isDark ? 'text-gray-200' : 'text-slate-800'
                            }`}
                          >
                            Open as Independent Window / New Tab
                          </label>
                        </div>
                        <p className={`text-[11px] pl-6 mt-0.5 ${isDark ? 'text-gray-400' : 'text-slate-500'}`}>
                          Opens directly in an independent window or new browser tab instead of an in-page modal.
                        </p>
                      </div>
                    )}
                  </div>
                </div>

                {/* Secured Toggle & Access Control (Available for ALL button types) */}
                <div
                  className={`p-3.5 rounded-xl border space-y-2.5 ${
                    formIsSecured
                      ? isDark
                        ? 'bg-amber-950/30 border-amber-500/40'
                        : 'bg-amber-50 border-amber-300'
                      : isDark
                      ? 'bg-gray-800/40 border-gray-700/70'
                      : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      <div className="p-2 rounded-lg bg-amber-500/20 text-amber-500 shrink-0">
                        {formIsSecured ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
                      </div>
                      <div>
                        <p className="font-bold text-xs">Secured (Protected Access)</p>
                        <p className={`text-[11px] mt-0.5 ${isDark ? 'text-gray-300' : 'text-slate-600'}`}>
                          Visible on page to everyone, but cannot be opened unless signed in with an Approved Gmail (strict View-Only, no copy or download).
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setFormIsSecured((prev) => !prev)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition shrink-0 ${
                        formIsSecured
                          ? 'bg-amber-600 hover:bg-amber-500 text-white border-amber-500 shadow'
                          : isDark
                          ? 'bg-gray-800 hover:bg-gray-700 text-gray-300 border-gray-600'
                          : 'bg-white hover:bg-slate-100 text-slate-700 border-slate-300'
                      }`}
                    >
                      {formIsSecured ? 'Secured: ON' : 'Secured: OFF'}
                    </button>
                  </div>

                  {formIsSecured && (
                    <div className="pt-1">
                      <label className="block font-semibold uppercase tracking-wider mb-1 text-[10px] text-amber-400">
                        Extra Approved Gmails for this Item (Optional — combines with Global Approved Gmails)
                      </label>
                      <input
                        type="text"
                        value={formAllowedEmailsText}
                        onChange={(e) => setFormAllowedEmailsText(e.target.value)}
                        placeholder="extra1@gmail.com, extra2@gmail.com"
                        className={`w-full rounded-xl px-3 py-2 text-xs border focus:outline-none font-mono ${
                          isDark
                            ? 'bg-gray-900 border-gray-700 text-white focus:border-amber-500'
                            : 'bg-white border-slate-300 text-slate-900 focus:border-amber-600'
                        }`}
                      />
                    </div>
                  )}
                </div>

                {/* Specific Input for each type */}
                {formTargetType === 'folder' && (
                  <div
                    className={`p-3.5 rounded-xl border flex items-start gap-2.5 ${
                      isDark
                        ? 'bg-amber-950/30 border-amber-500/30 text-amber-200'
                        : 'bg-amber-50 border-amber-200 text-amber-900'
                    }`}
                  >
                    <FolderTree className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold text-xs">Full Sub Folder Page</p>
                      <p className="text-[11px] opacity-90 mt-0.5 leading-relaxed">
                        Clicking this button will open a dedicated page titled with this button's name and description. Inside that page, you can add more buttons, upload files, or create unlimited nested sub folders.
                      </p>
                    </div>
                  </div>
                )}

                {formTargetType === 'url' && (
                  <div>
                    <label className="block font-semibold uppercase tracking-wider mb-1">
                      Destination URL / Web Link *
                    </label>
                    <div className="relative">
                      <input
                        type="text"
                        required={formTargetType === 'url'}
                        value={formLink}
                        onChange={(e) => setFormLink(e.target.value)}
                        placeholder="https://example.com or https://bpsc.gov.bd"
                        className={`w-full rounded-xl pl-3 pr-8 py-2 text-sm border focus:outline-none font-mono ${
                          isDark
                            ? 'bg-gray-800 border-gray-700 text-white focus:border-emerald-500'
                            : 'bg-slate-50 border-slate-300 text-slate-900 focus:border-emerald-600'
                        }`}
                      />
                      <ExternalLink className="w-4 h-4 absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
                    </div>
                  </div>
                )}

                {formTargetType === 'html' && (
                  <div>
                    <label className="block font-semibold uppercase tracking-wider mb-1 flex items-center justify-between">
                      <span>Direct HTML Code *</span>
                      <span className="text-[10px] lowercase font-normal opacity-75">
                        {driveConfig?.driveEmail
                          ? `Saves directly to Google Drive (${driveConfig.driveEmail})`
                          : 'Full <html> documents or custom widgets'}
                      </span>
                    </label>
                    <textarea
                      rows={4}
                      required={formTargetType === 'html' && !editingCard?.driveFileId}
                      value={formHtmlContent}
                      onChange={(e) => setFormHtmlContent(e.target.value)}
                      placeholder="<!DOCTYPE html><html><head><style>body { font-family: sans-serif; padding: 20px; }</style></head><body><h1>Welcome</h1><p>Your custom content here...</p></body></html>"
                      className={`w-full rounded-xl px-3 py-2 text-xs border focus:outline-none font-mono leading-relaxed resize-y ${
                        isDark
                          ? 'bg-gray-800 border-gray-700 text-emerald-300 focus:border-emerald-500'
                          : 'bg-slate-50 border-slate-300 text-slate-900 focus:border-emerald-600'
                      }`}
                    />
                  </div>
                )}

                {formTargetType === 'file' && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="block font-semibold uppercase tracking-wider">
                        Select Single or Multiple Files (All Types • Uploads to Google Drive) *
                      </label>
                      <span className="text-[10px] text-blue-400 font-semibold">
                        {driveConfig?.driveEmail
                          ? `Target Drive: ${driveConfig.driveEmail}`
                          : 'Connects Drive on save'}
                      </span>
                    </div>

                    <input
                      type="file"
                      multiple
                      ref={fileInputRef}
                      onChange={handleFileChange}
                      className="hidden"
                    />

                    <div
                      onClick={() => fileInputRef.current?.click()}
                      className={`border-2 border-dashed rounded-xl p-3.5 text-center cursor-pointer transition flex flex-col items-center justify-center gap-1.5 ${
                        isDark
                          ? 'border-gray-700 hover:border-emerald-500 bg-gray-800/50 hover:bg-gray-800'
                          : 'border-slate-300 hover:border-emerald-600 bg-slate-50 hover:bg-slate-100'
                      }`}
                    >
                      <CloudUpload className="w-5 h-5 text-blue-400" />
                      <div>
                        <p className="font-semibold text-xs">
                          {formSelectedFiles.length > 0 ? (
                            <span className="text-emerald-500">
                              {formSelectedFiles.length === 1
                                ? `Selected File: ${formSelectedFiles[0].name}`
                                : `Selected ${formSelectedFiles.length} Files for Google Drive Upload`}
                            </span>
                          ) : editingCard?.driveFileId ? (
                            <span className="text-blue-400">
                              Currently on Google Drive: {editingCard.fileName || editingCard.title} (Click to replace file)
                            </span>
                          ) : formFileName ? (
                            <span className="text-emerald-600 dark:text-emerald-400">
                              Selected File: {formFileName}
                            </span>
                          ) : (
                            'Click to Browse & Select Single or Multiple Files (Any Type)'
                          )}
                        </p>
                        <p className={`text-[10px] mt-0.5 ${isDark ? 'text-gray-400' : 'text-slate-500'}`}>
                          All file types supported (PDF, DOCX, XLSX, PPT, HTML, Audio, Video, Images, ZIP). Uploaded directly to Google Drive.
                        </p>
                      </div>
                    </div>

                    {fileReadError && (
                      <p className="text-xs text-red-500 font-medium">{fileReadError}</p>
                    )}

                    {formSelectedFiles.length > 0 && (
                      <div className="mt-2 space-y-1">
                        {formSelectedFiles.map((f, i) => (
                          <div
                            key={`${f.name}-${i}`}
                            className={`px-3 py-1.5 rounded-lg border text-[11px] font-mono flex items-center justify-between gap-2 ${
                              isDark
                                ? 'bg-gray-800/80 border-gray-700 text-gray-300'
                                : 'bg-slate-100 border-slate-300 text-slate-700'
                            }`}
                          >
                            <span className="truncate">{f.name}</span>
                            <span className="shrink-0 text-gray-400">
                              {(f.size / 1024).toFixed(1)} KB
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Fixed Modal Footer Actions */}
              <div
                className={`shrink-0 flex items-center justify-between gap-2 px-6 py-3.5 border-t ${
                  isDark
                    ? 'bg-gray-900/95 border-gray-800'
                    : 'bg-slate-50/95 border-slate-200'
                }`}
              >
                <div>
                  {!isAddMode && editingCard && (
                    <button
                      type="button"
                      disabled={isSavingCard}
                      onClick={() => {
                        const idToDelete = editingCard.id;
                        setEditingCard(null);
                        handleDeleteCard(idToDelete);
                      }}
                      className="px-3 py-2 text-xs font-semibold rounded-lg bg-red-100 hover:bg-red-600 dark:bg-red-950/60 dark:hover:bg-red-600 text-red-600 dark:text-red-300 hover:text-white transition flex items-center gap-1.5"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete</span>
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isSavingCard}
                    onClick={() => {
                      setEditingCard(null);
                      setIsAddMode(false);
                    }}
                    className={`px-4 py-2 font-medium rounded-lg ${
                      isDark ? 'text-gray-400 hover:text-white' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={
                      isSavingCard ||
                      (!formTitle.trim() && !(formTargetType === 'file' && formSelectedFiles.length > 0)) ||
                      (formTargetType === 'html' && !formHtmlContent.trim() && !editingCard?.driveFileId) ||
                      (formTargetType === 'file' &&
                        formSelectedFiles.length === 0 &&
                        !formFileData.trim() &&
                        !formHtmlContent.trim() &&
                        !editingCard?.driveFileId &&
                        !editingCard?.hasFileData) ||
                      (formTargetType === 'url' && !formLink.trim())
                    }
                    className={`px-5 py-2 text-white font-semibold rounded-lg shadow-md transition flex items-center gap-1.5 disabled:opacity-50 ${
                      formTargetType === 'folder'
                        ? 'bg-amber-600 hover:bg-amber-700'
                        : isDark
                        ? 'bg-emerald-500 hover:bg-emerald-600'
                        : 'bg-emerald-600 hover:bg-emerald-700'
                    }`}
                  >
                    {isSavingCard ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Uploading / Saving...</span>
                      </>
                    ) : (
                      <>
                        <Check className="w-4 h-4" />
                        <span>
                          {isAddMode
                            ? formTargetType === 'folder'
                              ? 'Create Sub Folder'
                              : formTargetType === 'file'
                              ? 'Upload to Google Drive'
                              : 'Create Button Card'
                            : 'Save Changes'}
                        </span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Floating Share Link / Status Toast Notification */}
      {shareToast && (
        <div className="fixed bottom-6 right-6 z-50 max-w-md p-4 rounded-2xl bg-gray-900/95 text-white border border-emerald-500/50 shadow-2xl backdrop-blur-md animate-in slide-in-from-bottom-5 fade-in duration-200">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-xl bg-emerald-500/20 text-emerald-400 shrink-0">
              <Check className="w-5 h-5" />
            </div>
            <div className="flex-1 min-w-0">
              <h4 className="text-xs font-bold text-white uppercase tracking-wider">
                {shareToast.message}
              </h4>
              {shareToast.url && (
                <>
                  <p className="text-xs text-gray-300 mt-1 truncate font-mono bg-gray-800/80 px-2 py-1 rounded border border-gray-700 select-all">
                    {shareToast.url}
                  </p>
                  <p className="text-[11px] text-emerald-400 mt-1">
                    Anyone clicking this URL will open this file directly.
                  </p>
                </>
              )}
            </div>
            <button
              onClick={() => setShareToast(null)}
              className="p-1 rounded-lg text-gray-400 hover:text-white transition"
              title="Close notification"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Multi-File Google Drive Uploader Modal */}
      <DriveUploadModal
        isOpen={showDriveUploadModal}
        isDark={isDark}
        folderPath={folderPath}
        currentFolderTitle={currentFolderCard?.title || 'Archives Home'}
        rootCards={rootCards}
        driveConfig={driveConfig}
        onConnectDrive={() => handleConnectDrive(true)}
        onUploadCompleted={async (createdCards, updatedFolderIds, resolvedRootFolderId) => {
          let nextTree = applyDriveFolderIdsToTree(rootCardsRef.current, updatedFolderIds);
          const existing = getCardsAtPath(nextTree, folderPathRef.current);
          nextTree = updateCardsAtPath(nextTree, folderPathRef.current, [
            ...existing,
            ...createdCards,
          ]);
          await saveRootTree(nextTree);
          if (
            resolvedRootFolderId &&
            driveConfigRef.current &&
            driveConfigRef.current.driveRootFolderId !== resolvedRootFolderId
          ) {
            const nextCfg = {
              ...driveConfigRef.current,
              driveRootFolderId: resolvedRootFolderId,
            };
            await saveDriveConfigToCloud(nextCfg);
            setDriveConfig(nextCfg);
          }
          setShareToast({
            message: `Uploaded ${createdCards.length} file(s) to Google Drive!`,
            url: '',
          });
          setTimeout(() => setShareToast(null), 3500);
        }}
        onClose={() => setShowDriveUploadModal(false)}
        sanitizeSlugFn={sanitizeSlug}
      />

      {/* Admin Drive Connection & Approved Gmails Modal */}
      <DriveSettingsAndAccessModal
        isOpen={driveSettingsTab !== null}
        initialTab={driveSettingsTab || 'drive'}
        isDark={isDark}
        driveConfig={driveConfig}
        hasActiveToken={hasDriveToken}
        onConnectDrive={async (forceSelect) => {
          await handleConnectDrive(Boolean(forceSelect));
        }}
        onReconnectToken={handleReconnectDriveToken}
        onRemoveDriveAccount={handleRemoveDriveAccount}
        onUpdateApprovedEmails={handleUpdateApprovedEmails}
        onSyncAllSecuredToDrive={() => handleSyncAllSecuredDrivePermissions()}
        onClose={() => setDriveSettingsTab(null)}
      />

      {/* Temporary Admin Migration Tool: Firebase -> Google Drive */}
      <FirebaseToDriveModal
        isOpen={showMigrationModal}
        isDark={isDark}
        rootCards={rootCards}
        driveConfig={driveConfig}
        onConnectDrive={() => handleConnectDrive(true)}
        idbGetFn={idbGet}
        idbDeleteFn={idbDelete}
        decompressDataFn={decompressData}
        onSaveMigratedTree={async (updatedRootCards, resolvedRootFolderId) => {
          await saveRootTree(updatedRootCards);
          if (
            resolvedRootFolderId &&
            driveConfigRef.current &&
            driveConfigRef.current.driveRootFolderId !== resolvedRootFolderId
          ) {
            const nextCfg = {
              ...driveConfigRef.current,
              driveRootFolderId: resolvedRootFolderId,
            };
            await saveDriveConfigToCloud(nextCfg);
            setDriveConfig(nextCfg);
          }
        }}
        onClose={() => setShowMigrationModal(false)}
      />

      {/* Move Card / Folder Modal */}
      <MoveCardModal
        card={movingCard}
        currentPath={folderPath}
        rootCards={rootCards}
        isDark={isDark}
        isMoving={isMovingCard}
        onConfirmMove={(card, targetPath) =>
          handleMoveCardToPath(card, folderPathRef.current, targetPath)
        }
        onClose={() => setMovingCard(null)}
      />

      {/* Secured Access Gate for Non-Approved / Signed-Out Visitors */}
      <SecuredAccessModal
        card={securedGate?.card || null}
        user={user}
        isDark={isDark}
        onAuthSuccess={(email) => {
          const gate = securedGate;
          if (!gate) return;
          const ok = isUserAuthorizedForCard(
            gate.card,
            gate.folderPath,
            rootCardsRef.current,
            email,
            isDeveloperMode,
            driveConfigRef.current
          );
          if (ok) {
            setSecuredGate(null);
            if (gate.card.targetType === 'folder') {
              setFolderPath([...gate.folderPath, gate.card.id]);
              const newUrl = getFolderPathUrl(
                [...gate.folderPath, gate.card.id],
                rootCardsRef.current
              );
              window.history.pushState(
                { folderPath: [...gate.folderPath, gate.card.id] },
                '',
                newUrl
              );
            } else {
              setIndependentWindowCard(gate.card);
              setIndependentFolderPath(gate.folderPath);
            }
          }
        }}
        onClose={() => setSecuredGate(null)}
      />

      {/* Explicit Confirmation Modal for Drive Mutations / Deletions */}
      <DriveConfirmModal
        dialog={confirmDialog}
        isDark={isDark}
        isBusy={isConfirmBusy}
        onCancel={() => {
          if (!isConfirmBusy) setConfirmDialog(null);
        }}
      />
    </div>
  );
};
