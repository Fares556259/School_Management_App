function maskParentPhone(parent?: string) {
  return parent?.replace(/\(([^)]+)\)/g, (_match, value) => {
    const digits = String(value).replace(/\D/g, '');
    return digits.length >= 8 ? `(${digits.slice(0, 2)}••••${digits.slice(-2)})` : '(••••)';
  });
}

/** UI metadata is derived from the tool result, never from generated text. */
export function buildReadPresentation(name: string, args: Record<string, any>, output: any, scope: { schoolId: string; schoolName?: string }, toolCallId: string) {
  if (!output || output.error || output.success === false || output.found === false) return { evidence: null, widget: null };
  if (output.scopeSchoolId && output.scopeSchoolId !== scope.schoolId) return { evidence: null, widget: null };
  if (name === 'search_school_knowledge') return {
    evidence: { source: 'school_knowledge', schoolId: scope.schoolId, schoolName: scope.schoolName, toolCallId, fetchedAt: output.fetchedAt, sources: output.sources || [], total: output.count || 0, verified: false, filters: { query: args.query || '' } as Record<string, string | number>, returned: output.sources?.length || 0, hasMore: false }, widget: null,
  };
  const rows = Array.isArray(output.students) ? output.students : Array.isArray(output.records) ? output.records : null;
  const total = [output.total, output.count, output.summary?.selectedCount, output.summary?.filteredPeriodCount, name === 'get_payments' ? rows?.length : undefined, output.unpaidCount, output.totalClasses, output.totalSessions].find(value => Number.isInteger(value) && value >= 0);
  const filters: Record<string, string | number> = {};
  const merged = { ...args, ...(output.filters || {}), ...(output.month ? { month: output.month } : {}), ...(output.year ? { year: output.year } : {}), ...(output.date ? { date: output.date } : {}) };
  for (const key of ['className', 'levelNumber', 'query', 'month', 'year', 'date', 'status', 'studentName', 'category']) {
    if (typeof merged[key] === 'string' || typeof merged[key] === 'number') filters[key] = merged[key];
  }
  if (output.period || output.periodFrench) filters.period = String(output.periodFrench || output.period);
  const evidence = { source: 'school_database', fetchedAt: output.fetchedAt, schoolId: scope.schoolId, schoolName: scope.schoolName, toolCallId, filters, total: total ?? null, returned: rows?.length ?? null, hasMore: output.hasMore === true, verified: true, sources: [] };
  if (name === 'get_daily_caisse' && output.summary) {
    const amount = (value: any) => Number.parseFloat(String(value).replace(/[^0-9.-]/g, '')) || 0;
    return { evidence, widget: { type: 'caisse' as const, data: { date: output.date, totalIncomes: amount(output.summary.totalIncomes), totalExpenses: amount(output.summary.totalExpenses), netCashBalance: amount(output.summary.netCashBalance), paymentsCount: output.summary.paymentsCount, expensesCount: output.summary.expensesCount } } };
  }
  if (name === 'get_financial_summary') return { evidence, widget: { type: 'finance_summary' as const, data: { period: output.periodFrench || output.period, collectionRate: output.collectionRate, trend: output.trend, periodKey: output.trend?.at(-1)?.month, incomeCategories: output.incomeCategories, expenseCategories: output.expenseCategories, totalRevenue: output.totalIncome, totalExpenses: output.totalExpense, netProfit: output.netProfit, unpaidTuition: output.unpaidTuition, unpaidStudentsCount: output.unpaidStudentsCount } } };
  if (name === 'get_student_profile' && output.student) {
    const student = output.student;
    const target = student.id;
    const identityRows = [
      ['Classe et niveau', [student.class, student.level].filter(Boolean).join(' · ')],
      ['Identifiant unique', student.nationalId], ['Date de naissance', student.birthday],
      ['Sexe', student.sex === 'MALE' ? 'Garçon' : student.sex === 'FEMALE' ? 'Fille' : undefined],
      ['Téléphone', student.phone], ['Adresse', student.address],
      ['Parent', [student.parent?.name, student.parent?.phone].filter(Boolean).join(' · ')],
      ['Tarif mensuel', student.tuitionSummary?.monthlyFee],
      ['Scolarité', [student.tuitionSummary?.totalPaid && `Payé ${student.tuitionSummary.totalPaid}`, student.tuitionSummary?.totalRemainingDue && `Reste ${student.tuitionSummary.totalRemainingDue}`].filter(Boolean).join(' · ')],
      ['Présence sur 30 jours', student.attendance30Days && `${student.attendance30Days.absences} absence(s) · ${student.attendance30Days.retards} retard(s)`],
      ['Dernières notes', student.recentGrades?.map((grade: any) => `${grade.subject} ${grade.score}`).join(' · ')],
    ].filter(([, detail]) => detail).map(([title, detail], index) => ({ key: `identity-${index}`, title, detail }));
    const tuitionRows = (student.tuitionSchedule ?? []).map((row: any, index: number) => ({
      key: `tuition-${index}`, title: row.period,
      subtitle: `Tarif ${row.fee} DT · Payé ${row.amountPaid} · Reste ${row.remainingDue}`,
    }));
    const receiptRows = (student.receipts ?? []).map((receipt: any) => ({
      key: receipt.id, title: `Reçu n° ${receipt.id.slice(-10).toUpperCase()}`, receiptId: receipt.id,
      subtitle: [receipt.paidAt?.slice(0, 10), receipt.paymentMethod].filter(Boolean).join(' · '),
      amount: receipt.amount,
    }));
    return { evidence, widget: { type: 'school_records' as const, data: {
      kind: name, title: student.fullName, photoUrl: student.photoUrl,
      rows: [...identityRows, ...tuitionRows, ...receiptRows], total: identityRows.length + tuitionRows.length + receiptRows.length,
      deletePrompt: target && `Supprime l’élève ${target}`,
      editPrompt: target && `Modifie l’élève ${target} : `,
      readPrompt: target && `Paiements de l’élève ${target}`,
      paymentPrompt: target && `Prépare un encaissement pour élève ${target}`,
    } } };
  }
  if (name === 'get_student_billing' && Array.isArray(output.rows)) {
    return { evidence, widget: { type: 'school_records' as const, data: {
      kind: name, title: output.beneficiary, total: output.rows.length,
      paymentPrompt: `Prépare un encaissement pour élève ${output.studentId}`,
      rows: output.rows.map((row: any, index: number) => ({
        key: String(index), title: row.label, subtitle: row.period,
        detail: `Payé ${row.paid} DT · Reste ${row.due} DT`,
      })),
    } } };
  }
  if (name === 'get_classes' && Array.isArray(output.classes)) {
    return { evidence, widget: { type: 'school_records' as const, data: {
      kind: name, title: 'Classes', total: output.classes.length,
      rows: output.classes.map((row: any, index: number) => ({
        key: String(index), title: row.name, subtitle: row.level,
        detail: [`${row.studentCount}/${row.capacity} élèves`, `Titulaire : ${row.supervisor}`, row.teachers?.join(', ')].filter(Boolean).join(' · '),
        editPrompt: `Modifie la classe ${row.name} : `,
        readPrompt: `Emploi du temps ${row.name}`,
        rosterPrompt: `Élèves de la classe ${row.name}`,
      })),
    } } };
  }
  if (name === 'get_class_timetable' && Array.isArray(output.schedule)) {
    return { evidence, widget: { type: 'school_records' as const, data: {
      kind: name, title: `Emploi du temps · ${output.class}`, className: output.class,
      total: output.schedule.length,
      rows: output.schedule.map((row: any, index: number) => ({
        key: String(index), title: row.subject, subtitle: `${row.day} · ${row.time}`,
        detail: [row.teacher, row.room].filter(Boolean).join(' · '),
        editPrompt: row.isDraft ? undefined : `Modifie la séance de la classe ${output.class} le ${row.day} à ${row.time.split(' - ')[0]} : `,
      })),
    } } };
  }
  if (!['get_students', 'get_payments', 'get_incomes', 'get_expenses'].includes(name) || !rows) return { evidence, widget: null };
  return { evidence, widget: { type: 'school_records' as const, data: {
    title: args.className ? `Classe ${args.className}` : ({ get_payments: 'Paiements', get_incomes: 'Recettes', get_expenses: 'Dépenses' } as any)[name] || 'Élèves', kind: name, total: total ?? rows.length, offset: output.offset || 0,
    rows: rows.map((student: any, index: number) => ({ key: String(index), studentId: name === 'get_students' ? student.id : undefined, title: student.fullName || student.studentName || student.title, subtitle: student.class || student.category, readPrompt: name === 'get_students' && student.id ? `Fiche de l’élève ${student.id}` : undefined, paymentPrompt: name === 'get_students' && student.id ? `Prépare un encaissement pour élève ${student.id}` : undefined, detail: name === 'get_students' ? [student.level && `Niveau ${student.level}`, student.nationalId, student.address, maskParentPhone(student.parent), ({ PAID: 'Payé', PARTIAL: 'Partiel', UNPAID: 'Non payé' } as Record<string, string>)[student.paymentStatus], ...(student.services || [])].filter(Boolean).join(' · ') : student.parent ? String(student.parent).replace(/\(([^)]+)\)/g, (_match, phone) => `(${String(phone).slice(0, 2)}••••${String(phone).slice(-2)})`) : student.parentName || student.date || null, editPrompt: student.editable && name === 'get_incomes' ? `Modifie la recette n°${student.id} : ` : student.editable && name === 'get_expenses' ? `Modifie la dépense n°${student.id} : ` : undefined, amount: name === 'get_payments' ? student.dueAmount : student.amount })),
    searchQuery: name === 'get_students' ? args.query : undefined,
    levelNumber: name === 'get_students' ? args.levelNumber : undefined,
    createPrompt: name === 'get_students' ? 'Ajoute un élève : ' : undefined,
    periodKey: name === 'get_students' && output.month && output.year ? `${output.year}-${String(output.month).padStart(2, '0')}` : undefined,
    paymentFilter: name === 'get_students' ? args.paymentStatus : undefined,
    className: args.className || null, classId: output.classId || null, hasMore: output.hasMore === true,
  } } };
}
