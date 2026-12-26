# Vérification de Hnia et de SnapSchool Web du 26 décembre 2026

**Branche de revue `hnia/school-workflows-20261226`.** Le lot est destiné à GitHub. Aucun déploiement, changement de modèle, migration distante ou envoi de communication. La base PostgreSQL temporaire a été arrêtée. Les contrôles sur Horizon ont été limités à la lecture. Les créations, modifications et suppressions des tests concernent uniquement des données fictives.

## Méthode et preuves

Les conversations Hnia enregistrent les questions, les appels d’outils et leur consommation. Pour préserver Horizon, on a examiné les traces existantes, recalculé les agrégats depuis les données scolaires et vérifié les métadonnées de la pièce jointe. Les dialogues ont été rejoués localement. Ces vérifications ne valent pas un essai de la nouvelle version sur le site public.

| Demande | Constat vérifié | Correction et vérification |
| --- | --- | --- |
| Impayés puis classe | La relance en derja a dérivé vers la consultation générique de fiches. La variante française n’a déclenché aucune lecture vérifiée. | Le suivi réutilise les paramètres d’une lecture exécutée, dans une discussion active du même administrateur et de la même école. Il ajoute la classe, conserve le statut et la période, puis interroge de nouveau la base. |
| Soldes de décembre 2026 en 2A | Le contrôle indépendant sur Horizon donne 2 impayés et 1 partiel, soit 180 + 180 + 169 = 529 DT. L’élève à jour est exclu des soldes. | Le calcul applique les tarifs du mois, de l’élève ou du niveau et les règlements effectifs. Avec des tarifs fictifs différents, les deux relances et les demandes explicites donnent les mêmes 3 lignes et 262,750 DT. Les lignes distinguent le montant versé du reste. |
| Carte des classes | Les noms proviennent du lien de responsabilité entre classe et enseignant, via Class.supervisor. Les effectifs 4, 3 et 4 concordent, avec 11 affectés et 3 sans classe. | La mention « Titulaire » précise le rôle. Les totaux séparent les inscriptions, les affectations et les élèves sans classe. La comparaison retient tous les premiers ex æquo sur l’effectif réel, indépendamment des places disponibles. |
| Annuaire et paie | L’ancien outil enseignants chargeait la paie même pour une liste simple. | L’annuaire sélectionne seulement prénom et nom. La paie a son outil, un contrôle de demande explicite côté serveur et un contrôle d’administrateur actif dans l’école active. Tests des rôles, du changement d’école, des demandes sans paie et du contenu de la trace d’annuaire. Aucun salaire réel n’est utilisé dans les tests. |
| Autres suivis | Une matière pouvait être prise pour un choix linguistique. Les suivis sans parent et famille perdaient leur filtre ou leur référence. | « Et le français ? » garde la classe. « W fi 2A bark ? » conserve le filtre sans parent. Pour « cette famille », une seule ligne identifiée dans un résultat complet permet de vérifier la scolarité de cet élève pour la période. Plusieurs lignes exigent une précision. Aucun cumul des frères et sœurs n’est supposé. |
| Planning | Des lignes Lesson portaient une heure de début et de fin identique. Les créneaux publiés TimetableSlot donnent les heures locales utiles. Sur Horizon, 15 séances de 1A totalisent 900 minutes, avec le cours du lundi de 08 h à 09 h vérifié. | Priorité au planning publié. Recherche par personne, classe, jour et matière. Les doublons demandent une précision. Somme des écarts entre heures locales, sans conversion d’une date fictive. Le test donne 2 h 05 pour deux séances de 50 et 75 minutes. Une durée manquante ne devient pas une heure par défaut. |
| États vides et changements de sujet | Un appel non effectué ne suffit pas pour annoncer zéro absence. | Tests du planning du lundi en français et derja latin et arabe, changement de classe puis retour, recherche sans résultat, classe inconnue, planning absent, effectif avec planning, absences par classe, date future, « Et hier ? », caisse des 25 et 26 décembre et nouvelle discussion. Les listes web limitent les coordonnées retournées. |

## Régressions de l’application

| Écran | Cause et décision | Vérification |
| --- | --- | --- |
| Tableau de bord | Le jour civil était décalé lors des conversions de dates. Le regroupement SQL dépendait aussi du fuseau de connexion. Les bornes du jour de Tunis sont désormais communes au graphique et aux indicateurs, début inclus et fin exclue. L’infobulle conserve les millimes. | Décalage du 25 au 24 et du 26 au 25 reproduit sur l’ancienne version en UTC. Tests de bornes, minuit, changement d’année, mois, année bissextile, cinq fuseaux côté JavaScript et trois côté PostgreSQL. Comparaison avec la caisse et survol dans Chromium. |
| Enseignants | Le filtre s’appuyait sur les classes dont l’enseignant est responsable. Il manquait des cours et créneaux affichés sur la fiche. | Les affectations directes, cours et créneaux publiés alimentent le même filtre et les indicateurs. Tests multi-classes, sans classe, recherche et visibilité selon le rôle. |
| Élèves | La création remplaçait une date vide par le 1er janvier 2010 en base. Le champ accepte déjà une valeur nulle. L’échéance annuelle vient de l’inscription configurée par l’école. | Création, modification d’un autre champ et relecture indépendante avec date nulle. Affichage du montant et de son échéance avant validation. Cas désactivé, différé, modifié et sans transport. Aucune correction en masse des anciennes dates. |
| Dépenses et revenus | La saisie supprimait le signe. La validation serveur acceptait zéro. Les libellés équivalents créaient des onglets distincts et la suppression pouvait laisser un filtre invisible. | Les écritures manuelles exigent un montant positif représentable au millime, au moins 0,001 DT et au plus trois décimales. Pas de conversion silencieuse de signe. Regroupement des catégories connues pour l’affichage, retour au périmètre complet si l’onglet disparaît. Création, édition, suppression, vérification de l’audit et refus d’accès hors école. |
| Ressources | La pièce de démonstration était un classeur Excel accessible lors du contrôle HTTP, avec un type de fichier cohérent. L’interface traitait les fichiers hors PDF comme des images. | Aperçu image ou PDF selon le type. Ouverture ou téléchargement du classeur sans visualiseur tiers. Tests de pièce manquante, refus HTTP et contenu inutilisable. |
| Langue | Plusieurs composants imposaient la direction du texte ou utilisaient des libellés fixes. | Adaptation de la fiche, du tableau de classe, des ressources, des périodes et des validations concernées. Contrôles ciblés en français, arabe et anglais, dont recherche et filtres élèves dans Chromium. Le navigateur reste maître de certains contrôles natifs. |
| Audit et annonces | Le montant d’origine d’un revenu supprimé était lu comme un encaissement. La création d’annonce oubliait la classe filtrée. | Le type d’événement est explicite. Le filtre d’annonce est repris à la création. Une annonce générale reste visible pour la classe concernée, selon le périmètre de diffusion existant. Vérifications des annonces générales, ciblées et individuelles avec rôles et classes autorisés. |

## Actions de Hnia

Le traitement des quatre actions distingue le recueil des champs, la recherche dans l’école, la préparation des valeurs réellement utilisées, la confirmation de la carte courante et l’écriture. Les échanges peuvent enregistrer un brouillon et son historique. Seule la confirmation peut déclencher une écriture métier.

- **Parent.** Le service ajoutait une ville en dur. Le brouillon n’invente plus de coordonnées et demande les champs obligatoires. Les deux formulations de changement d’adresse préparent une proposition. Les contrôles couvrent homonymes, autre école, annulation, modification et vérification indépendante de la cible.
- **Élève.** L’extraction perdait les champs étiquetés et le routage pouvait traiter la correction comme une nouvelle demande d’effectifs. La carte conserve les champs explicites et demande le sexe si nécessaire. L’aperçu montre le parent résolu, la classe, le niveau, le tarif et l’inscription. Les valeurs sont vérifiées de nouveau avant exécution. Un changement de prix impose de revoir la proposition.
- **Dépense.** Le message « Nouvelle catégorie » se fondait sur l’absence de dépenses précédentes. Aucune entité catégorie n’était créée. Le test de refus après 2,345 DT ne trouve aucune dépense. La correction de 3,111 à 4,222 DT invalide l’ancienne carte et garde le reste. Une confirmation de 1,234 DT produit une seule ligne et 188,766 DT nets sur 190 DT de recettes fictives.
- **Reprise.** Les questions sur les informations manquantes et les corrections reconnues sont traitées avant les raccourcis de lecture. La version de l’aperçu et la réservation atomique de l’action protègent contre une ancienne carte et deux validations concurrentes. La base et le journal d’audit sont relus par identifiant d’action. Une panne simulée avant exécution conserve la possibilité de reprendre. Un résultat incertain ne doit pas être renvoyé comme un succès certain.

## Tests exécutés

| Contrôle | Résultat |
| --- | --- |
| Tests Node Hnia hors intégrations | 73 réussis |
| Tests Node complémentaires sur l’école, la paie, les élèves, la caisse, les droits, les frais et le tableau de bord | 19 réussis |
| Intégrations PostgreSQL locales réparties sur cinq fichiers | 7 réussies. Les vérifications incluent le refus des dépassements et remises invalides, la persistance après remise et la répétition d’un paiement partiel sans doublon. |
| `npm run benchmark:hnia:reliability` | 87 scénarios réussis sur 87. Ce contrôle déterministe ne compare pas les fournisseurs de modèles. |
| `npm run test:imports` | Les quatre contrôles de préparation, famille, liste de classe et codes parents sont passés. |
| Chromium hors ligne | Modale Hnia préremplie et retour vers l’aperçu, liste élèves avec filtres combinés, survol du graphique et régressions de finances. Services ou sous-composants simulés. |
| TypeScript, ESLint, Next.js | Typage, lint et compilation de production réussis. Avertissements d’optimisation des images et de configuration locale de Node. |

La compilation et les suites avec base ont utilisé une copie isolée avec les fichiers de ce lot. Le typage, le lint, les imports et les deux scripts Chromium du dépôt ont aussi été contrôlés dans le dossier de travail. Un premier ajout au test de remise utilisait un mois d’une ancienne année. Le contrôle l’a refusé et le scénario utilise maintenant le calendrier de facturation effectif.

## Limites et suite

- Aucun essai sur téléphone, changement de fournisseur ou test payant. Les jeux de test utilisent des rémunérations fictives. Les tests ne démontrent pas l’origine de l’ancienne indisponibilité du service IA, du numéro proposé ou des heures identiques des lignes de cours historiques.
- La création d’élève est vérifiée de la demande à la base locale et à l’audit via les services. La modale est testée séparément, avec des réponses simulées. Le parcours dans un navigateur connecté au véritable serveur reste à valider sur un environnement jetable.
- Les demandes ouvertes hors des formulations reconnues peuvent nécessiter une précision. Pour la modification de parent, le flux contrôlé porte sur l’adresse. Les anciennes valeurs enregistrées ne sont pas réécrites.
- Les décisions de rattachement et de confidentialité, les notes sans matière et les rapports par courriel suspendus restent à examiner avec des cas dédiés. Aucun envoi réel. Les contrôles de langues et de pièces jointes ne couvrent pas chaque combinaison de navigateur, de serveur de fichiers et de rôle.
- Prochaine vérification recommandée sur une instance isolée avec de fausses identités, une session authentifiée, un navigateur connecté au serveur et un transport de notifications désactivé.

## Fichiers de ce lot

Les 82 fichiers de code et de test ci-dessous sont relatifs à SnapSchool_Web. Les travaux préexistants hors périmètre sont exclus de cette liste.

### Tests et scénarios Chromium

- `src/__tests__/assignment-lessons.test.ts`
- `src/__tests__/caisse-completeness.test.ts`
- `src/__tests__/dashboard-finance-integration.test.ts`
- `src/__tests__/dashboard-finance.test.ts`
- `src/__tests__/hnia-confirmation.test.ts`
- `src/__tests__/hnia-school-actions-integration.test.ts`
- `src/__tests__/hnia-school-actions.browser.ts`
- `src/__tests__/hnia-school-actions.test.ts`
- `src/__tests__/hnia-school-reads-integration.test.ts`
- `src/__tests__/hnia-school-reads.test.ts`
- `src/__tests__/school-workflows-integration.test.ts`
- `src/__tests__/school-workflows.test.ts`
- `src/__tests__/student-admin-mutations.test.ts`
- `src/__tests__/student-list.browser.ts`
- `src/__tests__/student-profile.test.ts`
- `src/__tests__/web-mutation-isolation.test.ts`

### Pages, composants du tableau de bord et API

- `src/app/(dashboard)/admin/actions/hniaActions.ts`
- `src/app/(dashboard)/admin/audit/AuditLogDetails.tsx`
- `src/app/(dashboard)/admin/audit/AuditLogTableClient.tsx`
- `src/app/(dashboard)/admin/components/DashboardAppendage.tsx`
- `src/app/(dashboard)/admin/components/DateRangeFilter.tsx`
- `src/app/(dashboard)/admin/components/GrowthAnalyticsChart.tsx`
- `src/app/(dashboard)/admin/components/HniaActionCard.tsx`
- `src/app/(dashboard)/admin/components/HniaReport.tsx`
- `src/app/(dashboard)/admin/finance/AddFinanceEntryModal.tsx`
- `src/app/(dashboard)/admin/finance/actions.ts`
- `src/app/(dashboard)/admin/page.tsx`
- `src/app/(dashboard)/list/announcements/page.tsx`
- `src/app/(dashboard)/list/expenses/ExpensesListClient.tsx`
- `src/app/(dashboard)/list/incomes/IncomesListClient.tsx`
- `src/app/(dashboard)/list/resources/page.tsx`
- `src/app/(dashboard)/list/students/StudentListClient.tsx`
- `src/app/(dashboard)/list/students/page.tsx`
- `src/app/(dashboard)/list/teachers/TeacherListClient.tsx`
- `src/app/(dashboard)/list/teachers/[id]/page.tsx`
- `src/app/(dashboard)/list/teachers/page.tsx`
- `src/app/api/mobile/admin/caisse/route.ts`

### Composants partagés

- `src/components/ClassStudentsTable.tsx`
- `src/components/CrudFormModal.tsx`
- `src/components/FinanceDetailsModal.tsx`
- `src/components/PaymentTimeline.tsx`
- `src/components/ProofViewerModal.tsx`
- `src/components/ResourceDetailsModal.tsx`
- `src/components/StudentDetailsModal.tsx`
- `src/components/forms/AnnouncementForm.tsx`
- `src/components/forms/ResourceForm.tsx`

### Routage, actions et lectures de Hnia

- `src/lib/agent/actionCards.ts`
- `src/lib/agent/actionContinuation.ts`
- `src/lib/agent/actionPolicy.ts`
- `src/lib/agent/continuation.ts`
- `src/lib/agent/enrollmentDraft.ts`
- `src/lib/agent/enrollmentFields.ts`
- `src/lib/agent/hniaPrompt.ts`
- `src/lib/agent/mobileAgent.ts`
- `src/lib/agent/mobileConfirmation.ts`
- `src/lib/agent/schoolActionDraft.ts`
- `src/lib/agent/schoolActionReview.ts`
- `src/lib/agent/schoolActionTurn.ts`
- `src/lib/agent/schoolInsights.ts`
- `src/lib/agent/schoolRead.ts`
- `src/lib/agent/toolRegistry.ts`
- `src/lib/agent/webBilling.ts`
- `src/lib/agent/webReadQueries.ts`
- `src/lib/agent/webReports.ts`

### Outils partagés et adaptateur Telegram

- `src/lib/telegram/agent.ts`
- `src/lib/telegram/tools/academicTools.ts`
- `src/lib/telegram/tools/index.ts`
- `src/lib/telegram/tools/readTools.ts`
- `src/lib/telegram/tools/schoolRecords.ts`
- `src/lib/telegram/tools/timetableTools.ts`
- `src/lib/telegram/tools/writeTools.ts`

### Services métier

- `src/lib/attachment.ts`
- `src/lib/auditAmount.ts`
- `src/lib/crudActions.ts`
- `src/lib/dashboardFinance.ts`
- `src/lib/dashboardPresets.ts`
- `src/lib/dashboardTrendQuery.ts`
- `src/lib/expenseAmount.ts`
- `src/lib/incomeCategories.ts`
- `src/lib/noticeScope.ts`
- `src/lib/studentCharges.ts`
- `src/lib/teacherDirectory.ts`

### Configuration propre à cette branche

- `vercel.json` désactive le déploiement Git automatique pour cette seule branche.

### Documentation de suivi

- `AGENTS.md`
- `docs/agents/README.md`
- `docs/agents/change-log.md`
- `docs/agents/current-state.md`
- `docs/agents/feature-map.md`
- `docs/agents/verification-hnia-2026-12-26.md`

## Complément du 26 décembre — Vérification avant publication

Les résultats ci-dessus correspondent à la première revue. Le contrôle suivant a utilisé une base synthétique distincte et aucun modèle distant. Les 94 tests hors ligne, 8 tests PostgreSQL, 87 scénarios de fiabilité et 4 contrôles d’import ont réussi. Trois scripts Chromium ont vérifié les cartes, la liste des élèves, le planning et le graphique. Le typage, le lint et la compilation Next.js ont réussi avec des avertissements.

- La date de naissance et le sexe explicite restent séparés pendant la saisie, la correction et la confirmation. Le test relit le dossier enregistré. Une date invalide bloque la création.
- La table des parents ne stocke pas de sexe. Le formulaire déduisait une valeur de la photo. Les champs obligatoires restent le prénom, le nom et le téléphone. La photo reste facultative.
- Les deux séances de 50 et 75 minutes donnent 2 h 05 min. Le contrôle du graphique vérifie les jours de Tunis au changement d’année et les totaux de 35,679 DT de recettes, 9,356 DT de dépenses et 26,323 DT de solde.
- Ces essais ne valident ni un compte Horizon connecté en production, ni les réponses d’un modèle réel. La publication se vérifie séparément dans Vercel.
