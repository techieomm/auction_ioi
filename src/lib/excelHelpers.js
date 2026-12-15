import * as XLSX from 'xlsx';

const VALID_ROLES = ['Batsman', 'Bowler', 'All-rounder', 'Wicketkeeper'];

function normalizeRole(raw = '') {
  const val = String(raw).trim().toLowerCase();
  if (val.includes('keep') || val === 'wk') return 'Wicketkeeper';
  if (val.includes('all')) return 'All-rounder';
  if (val.includes('bowl')) return 'Bowler';
  if (val.includes('bat')) return 'Batsman';
  return VALID_ROLES.find((r) => r.toLowerCase() === val) || 'Batsman';
}

function normalizeBowlingAction(raw = '') {
  const val = String(raw).trim().toLowerCase();
  if (val === 'yes' || val === 'y' || val === 'true') return 'Yes';
  if (val === 'no' || val === 'n' || val === 'false') return 'No';
  return 'N/A';
}

/**
 * Download an Excel (.xlsx) template file for bulk importing players.
 */
export function downloadPlayersTemplate() {
  const sampleRows = [
    {
      full_name: 'Aarav Deshmukh',
      department: 'SOT',
      year_of_study: 'Batch 2026',
      email: 'aarav.sot26@college.edu',
      phone: '9876543210',
      role: 'All-rounder',
      skill_rating: 9,
      legal_bowling_action: 'Yes',
      batting_style: 'Right-hand',
      bowling_style: 'Right-arm Medium',
      base_price: 100,
      is_marquee: false,
      approval_status: 'approved',
    },
  ];

  const ws = XLSX.utils.json_to_sheet(sampleRows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Players');
  XLSX.writeFile(wb, 'CPL_Players_Template.xlsx');
}

/**
 * Parse an uploaded .xlsx, .xls, or .csv file into validated player objects.
 */
export async function parsePlayersWorkbook(file, defaultBasePrice = 100) {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array' });
  const firstSheet = wb.SheetNames[0];
  if (!firstSheet) {
    throw new Error('The uploaded workbook has no sheets.');
  }

  const rawRows = XLSX.utils.sheet_to_json(wb.Sheets[firstSheet], { defval: '' });
  if (rawRows.length === 0) {
    throw new Error('The spreadsheet is empty.');
  }

  const validRows = [];
  const errors = [];

  rawRows.forEach((row, idx) => {
    const normalized = {};
    for (const [k, v] of Object.entries(row)) {
      normalized[String(k).trim().toLowerCase().replace(/[^a-z0-9]+/g, '_')] = v;
    }

    const fullName = String(
      normalized.full_name || normalized.name || normalized.enter_your_name || normalized.player_name || ''
    ).trim();

    if (!fullName) {
      errors.push(`Row ${idx + 2}: Missing player name — skipped.`);
      return;
    }

    const emailVal = String(
      normalized.email || normalized.college_email || normalized.enter_your_college_email_ || ''
    ).trim();

    const ratingRaw = Number(
      normalized.skill_rating ||
        normalized.rating ||
        normalized.how_much_do_you_rate_your_cricket_skill_s_mentioned_ ||
        ''
    );
    const skillRating =
      Number.isFinite(ratingRaw) && ratingRaw >= 1 && ratingRaw <= 10 ? Math.round(ratingRaw) : null;

    const actionVal = normalizeBowlingAction(
      normalized.legal_bowling_action ||
        normalized.bowling_action ||
        normalized.no_jerk ||
        ''
    );

    const baseRaw = Number(normalized.base_price || defaultBasePrice);
    const basePrice = Number.isFinite(baseRaw) && baseRaw > 0 ? Math.round(baseRaw) : defaultBasePrice;
    const approvalRaw = String(normalized.approval_status || 'approved').trim().toLowerCase();
    const approvalStatus = ['pending', 'approved', 'rejected'].includes(approvalRaw)
      ? approvalRaw
      : 'approved';

    const marqueeRaw = String(normalized.is_marquee || '').trim().toLowerCase();
    const isMarquee = marqueeRaw === 'true' || marqueeRaw === 'yes' || marqueeRaw === '1';

    validRows.push({
      full_name: fullName,
      department: String(normalized.department || normalized.dept || '').trim(),
      year_of_study: String(normalized.year_of_study || normalized.year || '').trim(),
      email: emailVal,
      phone: String(normalized.phone || normalized.mobile || '').trim(),
      role: normalizeRole(
        normalized.role || normalized.category || normalized.how_will_you_contribute_to_your_team_ || 'Batsman'
      ),
      skill_rating: skillRating,
      legal_bowling_action: actionVal,
      batting_style: String(normalized.batting_style || normalized.batting || '').trim(),
      bowling_style: String(normalized.bowling_style || normalized.bowling || '').trim(),
      base_price: basePrice,
      is_marquee: isMarquee,
      approval_status: approvalStatus,
    });
  });

  return { validRows, errors };
}

/**
 * Export full auction summary, all players, unsold players, and one sheet per team.
 */
export function exportAuctionResults({ teams = [], players = [], contactsMap = {}, settings = {} }) {
  const wb = XLSX.utils.book_new();
  const teamById = Object.fromEntries(teams.map((t) => [t.id, t]));

  const summaryRows = teams.map((t) => {
    const squad = players.filter((p) => p.sold_team_id === t.id && p.auction_status === 'sold');
    const spent = squad.reduce((acc, p) => acc + Number(p.sold_price || 0), 0);
    return {
      Team: t.name,
      Code: t.short_code,
      Captain: t.captain_name || '',
      Initial_Budget: t.initial_budget,
      Spent: spent,
      Remaining_Budget: t.budget_remaining,
      Squad_Count: squad.length,
    };
  });
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), 'Team Summary');

  const allPlayerRows = players.map((p) => ({
    Name: p.full_name,
    Captain: p.is_captain ? 'Yes' : 'No',
    Role: p.role,
    Marquee: p.is_marquee ? 'Yes' : 'No',
    Skill_Rating: p.skill_rating ?? '',
    Legal_Bowling_Action: p.legal_bowling_action || 'N/A',
    Department: p.department,
    Year: p.year_of_study,
    Email: contactsMap[p.id]?.email || '',
    Phone: contactsMap[p.id]?.phone || '',
    Batting_Style: p.batting_style,
    Bowling_Style: p.bowling_style,
    Base_Price: p.base_price,
    Approval: p.approval_status,
    Auction_Status: p.auction_status,
    Sold_To_Team: p.sold_team_id ? teamById[p.sold_team_id]?.name || '' : '',
    Sold_Price: p.sold_price ?? '',
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(allPlayerRows), 'All Players');

  const unsoldRows = players
    .filter((p) => p.auction_status === 'unsold')
    .map((p) => ({
      Name: p.full_name,
      Role: p.role,
      Skill_Rating: p.skill_rating ?? '',
      Legal_Bowling_Action: p.legal_bowling_action || 'N/A',
      Department: p.department,
      Year: p.year_of_study,
      Base_Price: p.base_price,
    }));
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(unsoldRows.length ? unsoldRows : [{ Info: 'No unsold players' }]),
    'Unsold'
  );

  teams.forEach((team) => {
    const squadRows = players
      .filter((p) => p.sold_team_id === team.id && p.auction_status === 'sold')
      .map((p, idx) => ({
        No: idx + 1,
        Name: p.full_name,
        Captain: p.is_captain || p.id === team.captain_player_id ? 'Yes' : 'No',
        Role: p.role,
        Skill_Rating: p.skill_rating ?? '',
        Legal_Bowling_Action: p.legal_bowling_action || 'N/A',
        Department: p.department,
        Year: p.year_of_study,
        Price: p.sold_price,
      }));
    const sheetName = `${team.short_code}_${team.name}`.replace(/[\\/*?:[\]]/g, '').slice(0, 30);
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(squadRows.length ? squadRows : [{ Info: 'No players bought yet' }]),
      sheetName || 'Team'
    );
  });

  const safeTitle = String(settings?.tournament_name || 'CPL_Auction')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .slice(0, 40);
  XLSX.writeFile(wb, `${safeTitle}_Results.xlsx`);
}
