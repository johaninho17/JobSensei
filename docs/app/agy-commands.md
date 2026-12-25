# Agy commands

Type these in the Agy panel (Chat or Console). `/help` always shows the full current list.

| Command | What it does |
|---|---|
| `/help` | Shows the available commands and keyboard shortcuts |
| `/model` | Picks a model for this conversation only. The app sets each task's model itself: change it in Agy → Actions → Models |
| `/effort` | Sets how hard Agy thinks in this conversation; each task's model already carries its level |
| `/usage` | Shows how much of your quota is left (also in Agy → Actions → Usage) |
| `/config` | Opens Agy's settings, including its colour scheme and **Enable Telemetry**: turn it off so Google doesn't use what Agy reads to improve its products |
| `/resume` | Opens an earlier conversation<!-- feature:candidates --> (only the open candidate's)<!-- /feature --> |
| `/clear` | Starts a fresh conversation (useful between jobs) |
| `/skills` | Lists the skills Agy has (JobSensei's come with the app) |
| `/permissions` | Shows what Agy may do. JobSensei sets these for you; leave them as they are |
| `/agents` | Lists custom agents |
| `/plugin` | Manages Agy plugins |
| `/hooks` | Manages Agy hooks |
| `/changelog` | Shows what changed in Agy |
| `/credits` | Shows your remaining credits |

## Tips

- **Quota running low:** the app moves each task to its fallback model in the other quota pool. Agy → Actions → Usage shows what's left and when it resets.
- **A slow or confused run:** `/clear`, then send the job again from the job's ⋯ menu.
- **JobSensei's instructions:** the app keeps Agy's skills up to date each time Agy starts; you don't need to install anything.
