// Aggregate the independent grade history off the UI thread. Keep one index for
// all semesters, preserving source order for the site's surname prefix matches.
const GRADE_POINTS = {
  'A+': 4, A: 4, 'A-': 3.67, 'B+': 3.33, B: 3, 'B-': 2.67,
  'C+': 2.33, C: 2, 'C-': 1.67, 'D+': 1.33, D: 1, 'D-': 0.67, F: 0
};

function splitCSVLine(line) {
  if (!line.includes('"')) return line.split(',');
  const fields = [];
  let start = 0, quoted = false;
  for (let i = 0; i <= line.length; i++) {
    if (line[i] === '"') quoted = !quoted;
    if (i === line.length || (line[i] === ',' && !quoted)) {
      const field = line.slice(start, i).trim();
      fields.push(field.startsWith('"') ? field.slice(1, -1).replace(/""/g, '"') : field);
      start = i + 1;
    }
  }
  return fields;
}

function buildGpaData(text) {
  const byCourse = new Map();
  const firstBreak = text.indexOf('\n');
  const headers = splitCSVLine(text.slice(0, firstBreak).trim()).map(h => h.trim());
  function column(name) {
    const index = headers.indexOf(name);
    if (index < 0) throw new Error('Missing grade column ' + name);
    return index;
  }
  const subject = column('Subject'), number = column('Number');
  const teacher = column('Primary Instructor');
  const grades = Object.keys(GRADE_POINTS);
  // A missing grade category contributes zero, like an empty cell.
  const columns = grades.map(grade => headers.indexOf(grade));
  const counts = new Array(grades.length);

  // Read each row once, without allocating a record for every CSV column.
  let start = firstBreak + 1;
  while (start < text.length) {
    let end = text.indexOf('\n', start);
    if (end < 0) end = text.length;
    const row = splitCSVLine(text.slice(start, end).trim());
    start = end + 1;
    const code = row[subject]?.trim(), courseNumber = row[number]?.trim();
    if (!code || !courseNumber || !row[teacher]) continue;
    let students = 0, points = 0;
    for (let i = 0; i < grades.length; i++) {
      const n = columns[i] < 0 ? 0 : parseInt(row[columns[i]], 10) || 0;
      counts[i] = n;
      students += n;
      points += n * GRADE_POINTS[grades[i]];
    }
    if (students <= 0) continue;
    const key = code + ' ' + courseNumber;
    for (const name of row[teacher].split(';')) {
      const lastName = name.split(',')[0].trim().toLowerCase();
      if (!lastName) continue;
      if (!byCourse.has(key)) byCourse.set(key, new Map());
      const instructors = byCourse.get(key);
      if (!instructors.has(lastName)) {
        const dist = {};
        for (const grade of grades) dist[grade] = 0;
        instructors.set(lastName, { gpa: 0, students: 0, dist });
      }
      const data = instructors.get(lastName);
      // Preserve the original per-section rounding before weighting by enrollment.
      const sectionGpa = points / students;
      data.gpa += sectionGpa * students;
      data.students += students;
      for (let i = 0; i < grades.length; i++) data.dist[grades[i]] += counts[i];
    }
  }
  if (!byCourse.size) throw new Error('No grade history found');
  for (const instructors of byCourse.values()) {
    for (const data of instructors.values()) data.gpa /= data.students;
  }
  return byCourse;
}

self.onmessage = async ({ data: url }) => {
  try {
    const response = await fetch(url, { priority: 'low' });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    self.postMessage({ byCourse: buildGpaData(await response.text()) });
  } catch (error) {
    self.postMessage({ error: error.message });
  }
};
