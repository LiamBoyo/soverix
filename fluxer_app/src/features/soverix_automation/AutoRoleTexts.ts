// SPDX-License-Identifier: AGPL-3.0-or-later

/** The automatic role part of the automation catalog, see AutomationMessages. AutoRoleSummary fills in the {parts}. */
export const AUTO_ROLE_TEXTS = {
	rolesTitle: {en: 'Automatic role', hu: 'Automatikus rang'},
	rolesCard: {
		en: 'Gives new members a role, when they have waited or accepted the rules.',
		hu: 'Rangot ad az új tagoknak, ha letelt a várakozás, vagy elfogadták a szabályzatot.',
	},
	rolesDescription: {
		en: 'Only members who join after this is turned on get the role. It always waits until the member passes the verification level of the community, and until a timeout or a detected raid is over. Bots do not get it.',
		hu: 'Csak azok kapják meg, akik a bekapcsolás után lépnek be. Mindig megvárja, hogy a tag teljesítse a közösség tagellenőrzési szintjét, és hogy véget érjen az ideiglenes korlátozása vagy az észlelt raid. Botok nem kapják meg.',
	},
	rolesEnable: {en: 'Give new members a role', hu: 'Rang adása az új tagoknak'},
	rolesSummaryTitle: {en: 'In short', hu: 'Röviden'},
	rolesSummary: {
		en: '{when}, new members get {roles}{accept}.',
		hu: 'Az új tagok {when} kapják meg {roles}{accept}.',
	},
	rolesSummaryNow: {en: 'Right after joining', hu: 'a belépés után azonnal'},
	rolesSummaryLater: {en: '{length} after joining', hu: '{length} után'},
	rolesSummaryOne: {en: 'the {role} role', hu: '{article} {role} rangot'},
	rolesSummaryMany: {en: 'these roles: {roles}', hu: 'ezeket a rangokat: {roles}'},
	rolesSummaryAccept: {en: ', if they have accepted the rules', hu: ', ha elfogadták a szabályzatot'},
	rolesSummaryEmpty: {en: 'Choose a role first.', hu: 'Előbb válassz rangot.'},
	rolesPick: {en: 'Roles to give', hu: 'Kiosztandó rangok'},
	rolesPickNote: {
		en: 'At most five, below your highest role. Roles with moderation or management permissions are not offered. Whoever loses the role later does not get it back.',
		hu: 'Legfeljebb öt, a legmagasabb rangod alatt. A moderátori vagy kezelői jogú rangok nem választhatók. Akiről később lekerül a rang, az nem kapja vissza.',
	},
	rolesDelay: {en: 'Wait after joining', hu: 'Várakozás a belépés után'},
	rolesDelayLength: {en: 'Length of the wait', hu: 'A várakozás hossza'},
	rolesAccept: {en: 'Role that shows the rules were accepted', hu: 'A szabályzat elfogadását jelző rang'},
	rolesAcceptNone: {en: 'No condition', hu: 'Nincs ilyen feltétel'},
	rolesAcceptNote: {
		en: 'Members pick this role themselves on the Roles page. There is no time limit: the turn of a member stays as long as they are in the community. Dropping this role later does not take the automatic role away.',
		hu: 'Ezt a rangot a tagok maguk veszik fel a Szerepkörök oldalon. Nincs határidő: a tag addig jogosult marad, amíg a közösségben van. Ha később leveszi ezt a rangot, az automatikus rang megmarad.',
	},
	rolesAcceptRules: {
		en: 'Needs the accepted rules of the onboarding',
		hu: 'Kell hozzá az onboarding szabályzatának elfogadása',
	},
	rolesAcceptRulesNote: {
		en: 'New members get the role when they have accepted the rules in the onboarding. Members from before the rules do not have to.',
		hu: 'Az új tagok akkor kapják meg a rangot, ha az onboardingban elfogadták a szabályzatot. Aki a szabályzat bekapcsolása előtt lépett be, annak nem kell elfogadnia.',
	},
	rolesAcceptRulesMissing: {
		en: 'The onboarding has no rules turned on right now, so nobody gets the automatic role. Turn them on, or turn this condition off.',
		hu: 'Az onboardingban most nincs bekapcsolt szabályzat, ezért senki nem kapja meg az automatikus rangot. Kapcsold be, vagy vedd ki ezt a feltételt!',
	},
	rolesAcceptOff: {
		en: 'This condition cannot be chosen, because self-assignable roles are turned off on this instance. An administrator of the instance can turn them on.',
		hu: 'Ez a feltétel most nem választható, mert az önállóan választható szerepkörök ezen a példányon ki vannak kapcsolva. A példány adminisztrátora tudja bekapcsolni.',
	},
	rolesAcceptEmpty: {
		en: 'No role can be chosen here yet. In the role settings turn on self-assignable roles, and add a role like “I accept the rules” to a section that is open to everyone.',
		hu: 'Itt még nincs választható rang. A szerepkörök beállításainál kapcsold be az önállóan választható szerepköröket, és tegyél egy mindenkinek nyitott szakaszba egy „Elfogadom a szabályzatot” rangot.',
	},
	rolesLocked: {
		en: 'You need the permission to manage roles to change this.',
		hu: 'Ezt csak az módosíthatja, akinek a szerepkörök kezeléséhez is van joga.',
	},
	rolesStopped: {
		en: 'Nobody gets a role until this is fixed. The waiting members keep their turn.',
		hu: 'Amíg ez nincs javítva, senki nem kap rangot. A várakozó tagok jogosultsága megmarad.',
	},
	rolesUnknown: {en: 'Deleted role', hu: 'Törölt rang'},
	rolesProblem_role_missing: {
		en: 'This role was deleted. Remove it from the list:',
		hu: 'Ezt a rangot törölték. Vedd ki a listából:',
	},
	rolesProblem_role_managed: {
		en: 'This role belongs to a bot, it cannot be given:',
		hu: 'Ez a rang egy bothoz tartozik, nem osztható ki:',
	},
	rolesProblem_role_dangerous: {
		en: 'This role has moderation or management permissions now, so it is not given automatically:',
		hu: 'Ez a rang időközben moderátori vagy kezelői jogot kapott, ezért nem osztható ki automatikusan:',
	},
	rolesProblem_accept_disabled: {
		en: 'Self-assignable roles are turned off on this instance, so members cannot accept the rules with this role:',
		hu: 'Az önállóan választható szerepkörök ki vannak kapcsolva ezen a példányon, ezért ezzel a ranggal most nem fogadható el a szabályzat:',
	},
	rolesProblem_accept_missing: {
		en: 'The role that shows the rules were accepted was deleted. Choose another one, or remove the condition.',
		hu: 'A szabályzat elfogadását jelző rangot törölték. Válassz másikat, vagy töröld a feltételt.',
	},
	rolesProblem_accept_not_self_assignable: {
		en: 'Members can no longer pick this role freely. It is not among the self-assignable roles, its section is limited to some roles, or self-assignable roles are turned off in this community:',
		hu: 'Ezt a rangot a tagok már nem vehetik fel szabadon. Nincs az önállóan választható szerepkörök között, a szakasza csak bizonyos rangoknak nyitott, vagy az önálló választás ki van kapcsolva ebben a közösségben:',
	},
	rolesErrorDisabled: {
		en: 'Automatic roles are turned off on this instance.',
		hu: 'Az automatikus rang ki van kapcsolva ezen a példányon.',
	},
	rolesErrorIncomplete: {en: 'Choose at least one role first.', hu: 'Előbb válassz legalább egy rangot.'},
	rolesErrorUnavailable: {
		en: 'One of the roles was deleted or cannot be given. Remove it from the list.',
		hu: 'Az egyik rangot törölték, vagy nem osztható ki. Vedd ki a listából.',
	},
	rolesErrorDangerous: {
		en: 'A role with moderation or management permissions cannot be given automatically.',
		hu: 'Moderátori vagy kezelői jogú rang nem osztható ki automatikusan.',
	},
	rolesErrorForbidden: {
		en: 'You can only choose roles below your highest role.',
		hu: 'Csak a legmagasabb rangodnál alacsonyabb rangot választhatsz.',
	},
	rolesErrorAccept: {
		en: 'The role that shows the rules were accepted must be one that every member can pick on the Roles page, and not one of the automatic roles.',
		hu: 'A szabályzat elfogadását jelző rangot minden tagnak fel kell tudnia venni a Szerepkörök oldalon, és nem lehet a kiosztandó rangok között.',
	},
	audit_roles_on: {en: 'Turned on the automatic role', hu: 'Bekapcsolta az automatikus rangot'},
	audit_roles_off: {en: 'Turned off the automatic role', hu: 'Kikapcsolta az automatikus rangot'},
	audit_roles_role: {en: 'New members get {role}', hu: 'Az új tagok ezt a rangot kapják: {role}'},
	audit_roles_none: {en: 'Removed every automatic role', hu: 'Minden automatikus rangot kivett'},
	audit_roles_delay: {
		en: 'The wait before the automatic role is {length} now',
		hu: 'Az automatikus rang előtti várakozás mostantól {length}',
	},
	audit_roles_delay_none: {
		en: 'Removed the wait before the automatic role',
		hu: 'Törölte az automatikus rang előtti várakozást',
	},
	audit_roles_accept: {
		en: 'The automatic role needs {role} first',
		hu: 'Az automatikus ranghoz előbb ez a rang kell: {role}',
	},
	audit_roles_rules_on: {
		en: 'The automatic role needs the accepted rules of the onboarding',
		hu: 'Az automatikus ranghoz el kell fogadni az onboarding szabályzatát',
	},
	audit_roles_rules_off: {
		en: 'The automatic role does not need the rules of the onboarding any more',
		hu: 'Az automatikus ranghoz már nem kell elfogadni az onboarding szabályzatát',
	},
	audit_roles_accept_none: {
		en: 'The automatic role does not need accepted rules any more',
		hu: 'Az automatikus ranghoz már nem kell elfogadni a szabályzatot',
	},
} as const;
