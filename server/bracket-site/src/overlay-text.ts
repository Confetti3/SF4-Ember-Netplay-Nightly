// Labels for the OBS overlay pages: short, they sit on a stream at 1080p.
// The site's own table; the game's catalogs (locales/*.po) are not touched.
// The codes are the 14 file names in locales/. "{n}" is replaced by the caller.

export const OVERLAY_KEYS = [
  "overlay.winners", "overlay.losers", "overlay.grand_final", "overlay.reset", "overlay.final",
  "overlay.semifinal", "overlay.quarterfinal", "overlay.round", "overlay.pools", "overlay.up_next",
  "overlay.on_stream", "overlay.casters", "overlay.standings", "overlay.rank", "overlay.wins",
  "overlay.losses", "overlay.points", "overlay.buchholz", "overlay.champion", "overlay.second",
  "overlay.third", "overlay.in_review", "overlay.first_to", "overlay.tbd", "overlay.live",
  "overlay.bracket", "overlay.podium", "overlay.vs", "overlay.pool",
  "overlay.game", "overlay.between", "overlay.set_over", "overlay.wins_set", "overlay.pinned", "overlay.manual",
  "overlay.scoreboard", "overlay.ticker", "overlay.replay",
] as const;

export type OverlayKey = (typeof OVERLAY_KEYS)[number];
type Table = Record<OverlayKey, string>;

/** One row per locale, values in OVERLAY_KEYS order. */
const ROWS: Record<string, string[]> = {
  en: ["Winners", "Losers", "Grand Final", "Bracket Reset", "Final", "Semifinal", "Quarterfinal", "Round {n}", "Pools", "Up next", "On stream", "Casters", "Standings", "Rank", "W", "L", "Pts", "Buchholz", "Champion", "2nd", "3rd", "In review", "First to {n}", "TBD", "LIVE", "Bracket", "Podium", "vs", "Pool {n}", "Game {n}", "Between games", "Set over", "{n} wins", "Pinned", "Manual", "Scoreboard", "Ticker", "Replay"],
  "pt-BR": ["Vencedores", "Perdedores", "Grande Final", "Reset da Chave", "Final", "Semifinal", "Quartas de final", "Rodada {n}", "Grupos", "A seguir", "No ar", "Comentaristas", "Classificação", "Pos.", "V", "D", "Pts", "Buchholz", "Campeão", "2º", "3º", "Em revisão", "Primeiro a {n}", "A definir", "AO VIVO", "Chave", "Pódio", "vs", "Grupo {n}", "Jogo {n}", "Entre jogos", "Fim do set", "{n} vence", "Fixado", "Manual", "Placar", "Letreiro", "Replay"],
  "es-419": ["Ganadores", "Perdedores", "Gran Final", "Reinicio de llave", "Final", "Semifinal", "Cuartos de final", "Ronda {n}", "Grupos", "A continuación", "En directo", "Comentaristas", "Posiciones", "Pos.", "G", "P", "Pts", "Buchholz", "Campeón", "2.º", "3.º", "En revisión", "Primero a {n}", "Por definir", "EN VIVO", "Llave", "Podio", "vs", "Grupo {n}", "Juego {n}", "Entre juegos", "Fin del set", "Gana {n}", "Fijado", "Manual", "Marcador", "Cintillo", "Repetición"],
  "es-ES": ["Ganadores", "Perdedores", "Gran Final", "Reinicio de cuadro", "Final", "Semifinal", "Cuartos de final", "Ronda {n}", "Grupos", "A continuación", "En directo", "Comentaristas", "Clasificación", "Pos.", "G", "P", "Pts", "Buchholz", "Campeón", "2.º", "3.º", "En revisión", "Primero a {n}", "Por determinar", "EN DIRECTO", "Cuadro", "Podio", "vs", "Grupo {n}", "Juego {n}", "Entre juegos", "Fin del set", "Gana {n}", "Fijado", "Manual", "Marcador", "Cintillo", "Repetición"],
  fr: ["Gagnants", "Perdants", "Grande finale", "Reset du bracket", "Finale", "Demi-finale", "Quart de finale", "Round {n}", "Poules", "À suivre", "À l'écran", "Commentateurs", "Classement", "Rang", "V", "D", "Pts", "Buchholz", "Champion", "2e", "3e", "En vérification", "Premier à {n}", "À définir", "EN DIRECT", "Bracket", "Podium", "vs", "Poule {n}", "Manche {n}", "Entre les manches", "Fin du set", "{n} gagne", "Épinglé", "Manuel", "Tableau des scores", "Bandeau", "Rediffusion"],
  it: ["Vincitori", "Perdenti", "Finale Assoluta", "Reset del tabellone", "Finale", "Semifinale", "Quarti di finale", "Turno {n}", "Gironi", "Prossimo", "In diretta", "Commentatori", "Classifica", "Pos.", "V", "S", "Pt", "Buchholz", "Campione", "2º", "3º", "In revisione", "Primo a {n}", "Da definire", "LIVE", "Tabellone", "Podio", "vs", "Girone {n}", "Partita {n}", "Tra le partite", "Set concluso", "Vince {n}", "Fissato", "Manuale", "Tabellone", "Barra notizie", "Replay"],
  de: ["Gewinner", "Verlierer", "Grand Final", "Bracket-Reset", "Finale", "Halbfinale", "Viertelfinale", "Runde {n}", "Gruppen", "Als Nächstes", "Im Stream", "Kommentatoren", "Tabelle", "Platz", "S", "N", "Pkt", "Buchholz", "Sieger", "2.", "3.", "In Prüfung", "Erster auf {n}", "offen", "LIVE", "Bracket", "Podium", "vs", "Gruppe {n}", "Spiel {n}", "Zwischen den Spielen", "Satz vorbei", "{n} gewinnt", "Angeheftet", "Manuell", "Anzeigetafel", "Laufband", "Wiederholung"],
  nl: ["Winnaars", "Verliezers", "Grote finale", "Bracket-reset", "Finale", "Halve finale", "Kwartfinale", "Ronde {n}", "Poules", "Hierna", "In de stream", "Commentatoren", "Stand", "Pos.", "W", "V", "Ptn", "Buchholz", "Kampioen", "2e", "3e", "In controle", "Eerste tot {n}", "Nog open", "LIVE", "Bracket", "Podium", "vs", "Poule {n}", "Game {n}", "Tussen games", "Set voorbij", "{n} wint", "Vastgezet", "Handmatig", "Scorebord", "Nieuwsbalk", "Herhaling"],
  pl: ["Zwycięzcy", "Przegrani", "Wielki finał", "Reset drabinki", "Finał", "Półfinał", "Ćwierćfinał", "Runda {n}", "Grupy", "Następny", "Na streamie", "Komentatorzy", "Tabela", "Msc.", "Z", "P", "Pkt", "Buchholz", "Mistrz", "2.", "3.", "Do sprawdzenia", "Do {n} wygranych", "Do ustalenia", "NA ŻYWO", "Drabinka", "Podium", "vs", "Grupa {n}", "Gra {n}", "Między grami", "Koniec seta", "Wygrywa {n}", "Przypięte", "Ręcznie", "Tablica wyników", "Pasek", "Powtórka"],
  cs: ["Vítězové", "Poražení", "Velké finále", "Reset pavouka", "Finále", "Semifinále", "Čtvrtfinále", "Kolo {n}", "Skupiny", "Další", "Ve streamu", "Komentátoři", "Tabulka", "Poř.", "V", "P", "Body", "Buchholz", "Šampion", "2.", "3.", "Ke kontrole", "Do {n} výher", "Zatím nejasné", "ŽIVĚ", "Pavouk", "Stupně vítězů", "vs", "Skupina {n}", "Hra {n}", "Mezi hrami", "Konec setu", "Vítězí {n}", "Připnuto", "Ručně", "Výsledková tabule", "Lišta", "Záznam"],
  ru: ["Верхняя сетка", "Нижняя сетка", "Гранд-финал", "Сброс сетки", "Финал", "Полуфинал", "Четвертьфинал", "Раунд {n}", "Группы", "Далее", "В эфире", "Комментаторы", "Таблица", "Место", "П", "Пр", "Очки", "Бухгольц", "Чемпион", "2-е", "3-е", "На проверке", "До {n} побед", "Не определён", "В ЭФИРЕ", "Сетка", "Пьедестал", "vs", "Группа {n}", "Игра {n}", "Между играми", "Сет окончен", "Победа: {n}", "Закреплено", "Вручную", "Табло", "Бегущая строка", "Повтор"],
  ja: ["勝者側", "敗者側", "グランドファイナル", "ブラケットリセット", "決勝", "準決勝", "準々決勝", "ラウンド{n}", "プール", "次の試合", "配信中", "解説", "順位表", "順位", "勝", "敗", "勝点", "ブッフホルツ", "優勝", "2位", "3位", "確認中", "{n}本先取", "未定", "LIVE", "トーナメント表", "表彰台", "vs", "プール{n}", "第{n}試合", "試合間", "セット終了", "{n}の勝利", "固定", "手動", "スコアボード", "ティッカー", "リプレイ"],
  ko: ["승자조", "패자조", "그랜드 파이널", "대진 리셋", "결승", "준결승", "8강", "{n}라운드", "조별 풀", "다음 경기", "방송 중", "해설", "순위표", "순위", "승", "패", "승점", "부홀츠", "우승", "2위", "3위", "검토 중", "{n}선승", "미정", "LIVE", "대진표", "시상대", "vs", "{n}조", "{n}번째 게임", "게임 사이", "세트 종료", "{n} 승리", "고정됨", "수동", "스코어보드", "티커", "리플레이"],
  "zh-Hans": ["胜者组", "败者组", "总决赛", "对阵重置", "决赛", "半决赛", "四分之一决赛", "第{n}轮", "小组", "下一场", "直播中", "解说", "积分榜", "排名", "胜", "负", "积分", "布赫霍尔茨", "冠军", "亚军", "季军", "复核中", "先赢{n}局", "待定", "直播", "对阵表", "领奖台", "vs", "{n}组", "第{n}局", "局间", "本局结束", "{n}获胜", "已固定", "手动", "记分牌", "滚动条", "回放"],
};

export const OVERLAY_LOCALES: string[] = Object.keys(ROWS);

export const OVERLAY_TEXT: Record<string, Table> = Object.fromEntries(
  Object.entries(ROWS).map(([lang, values]) => {
    if (values.length !== OVERLAY_KEYS.length) throw new Error(`overlay text ${lang}: ${values.length} values for ${OVERLAY_KEYS.length} keys`);
    return [lang, Object.fromEntries(OVERLAY_KEYS.map((key, i) => [key, values[i] as string])) as Table];
  }),
);

/** The labels for a locale code; an unknown or missing code gives English. */
export function textFor(lang: string | null | undefined): Table {
  return (lang !== undefined && lang !== null && Object.hasOwn(OVERLAY_TEXT, lang) ? OVERLAY_TEXT[lang] : OVERLAY_TEXT.en) as Table;
}
