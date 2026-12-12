-- Rule radar (src/rules). Date of the latest official step a rule's pages print, so a reading of
-- an older page never overwrites what a newer one said.
ALTER TABLE rule_changes ADD COLUMN last_action TEXT;
