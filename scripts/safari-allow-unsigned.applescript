-- Turns on Safari's "Allow unsigned extensions". Safari asks for your password; this script
-- never reads or stores it, it only waits. Needs Accessibility access for the calling app.
-- The setting resets whenever Safari quits, so run it once per Safari session.

on findCheckbox(labelText)
	-- Settings controls sit two groups below the window; "entire contents" does not reach them.
	tell application "System Events" to tell process "Safari"
		try
			if exists checkbox labelText of group 1 of group 1 of window 1 then return checkbox labelText of group 1 of group 1 of window 1
		end try
	end tell
	return missing value
end findCheckbox

on waitCheckbox(labelText)
	repeat 20 times
		set box to my findCheckbox(labelText)
		if box is not missing value then return box
		delay 0.5
	end repeat
	error "Could not find the \"" & labelText & "\" checkbox. Turn it on by hand."
end waitCheckbox

on openTab(tabName)
	tell application "System Events" to tell process "Safari"
		repeat 20 times
			if exists button tabName of toolbar 1 of window 1 then
				click button tabName of toolbar 1 of window 1
				return
			end if
			delay 0.5
		end repeat
	end tell
	error "Could not find the " & tabName & " tab in Safari Settings (English UI expected)."
end openTab

-- Optional argument: the containing app's name. Only the extension "from <name>" gets ticked.
on enableFrom(appName)
	tell application "System Events" to tell process "Safari"
		repeat 20 times
			if exists table 1 of scroll area 1 of group 1 of group 1 of group 1 of window 1 then exit repeat
			delay 0.5
		end repeat
		repeat with r in rows of table 1 of scroll area 1 of group 1 of group 1 of group 1 of window 1
			set selected of r to true
			delay 0.5
			set matched to false
			repeat with t in static texts of group 2 of group 1 of group 1 of window 1
				if (value of t as text) ends with ("from " & appName) then set matched to true
			end repeat
			if matched then
				set box to checkbox 1 of UI element 1 of r
				if (value of box as integer) is 0 then click box
				delay 1
				if (value of box as integer) is 1 then return "Enabled the extension from " & appName & "."
				return "Safari is asking to confirm enabling the extension from " & appName & "."
			end if
		end repeat
	end tell
	error "No extension from " & appName & " in the list. Tick it by hand."
end enableFrom

on run argv
tell application "Safari" to activate
delay 1
tell application "System Events" to tell process "Safari"
	click (first menu item of menu 1 of menu bar item "Safari" of menu bar 1 whose name starts with "Settings")
end tell
delay 1

my openTab("Advanced")
set devBox to my waitCheckbox("Show features for web developers")
tell application "System Events" to if (value of devBox as integer) is 0 then click devBox

my openTab("Developer")
set unsignedBox to my waitCheckbox("Allow unsigned extensions")
tell application "System Events" to if (value of unsignedBox as integer) is 0 then click unsignedBox

-- Give the person up to two minutes to answer the password prompt.
repeat 240 times
	try
		set box to my findCheckbox("Allow unsigned extensions")
		if box is not missing value then
			tell application "System Events" to set isOn to (value of box as integer) is 1
			if isOn then
				my openTab("Extensions")
				if (count of argv) > 0 then return my enableFrom(item 1 of argv)
				return "Unsigned extensions are allowed. Tick the extension in the Extensions list."
			end if
		end if
	end try
	delay 0.5
end repeat
error "\"Allow unsigned extensions\" is still off (password prompt not completed)."
end run
