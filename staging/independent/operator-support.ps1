# Staging-only operator console. Use existing diagnostic token, not a service role key.
$ErrorActionPreference = 'Stop'
$url = 'https://axplxnnqsdfxtvgcgvnj.supabase.co/functions/v1/staging-admin-support'
# Legacy anon JWT is public, not a privileged credential.
$anon = Read-Host 'Staging legacy anon public key (not service_role)'
if ($anon -notmatch '^eyJ') { throw 'Enter the staging legacy anon public JWT only.' }
$claims = $anon.Split('.')[1].Replace('-','+').Replace('_','/')
while ($claims.Length % 4) { $claims += '=' }
$decoded = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($claims)) | ConvertFrom-Json
if ($decoded.role -ne 'anon' -or $decoded.ref -ne 'axplxnnqsdfxtvgcgvnj') { throw 'Wrong project or role.' }
$secret = Read-Host 'Staging diagnostic token' -AsSecureString
$cred = New-Object System.Management.Automation.PSCredential('operator',$secret)
$headers = @{ Authorization = "Bearer $anon"; apikey = $anon; 'x-staging-check-token' = $cred.GetNetworkCredential().Password }
function Call-Queue($body) { Invoke-RestMethod -Method Post -Uri $url -Headers $headers -ContentType 'application/json' -Body ($body | ConvertTo-Json) }
try {
  do {
    Write-Host 'STAGING ONLY | 1 List | 2 View thread | 3 Reply | 4 Close | 0 Exit'
    $choice = Read-Host 'Choose'
    switch ($choice) {
      '1' { (Call-Queue @{action='list'}).tickets | Format-Table id,customer_number,case_number,subject,status -AutoSize }
      '2' { (Call-Queue @{action='thread';ticket_id=(Read-Host 'Ticket ID')}).replies | Format-Table author_role,message,created_at -Wrap }
      '3' { Call-Queue @{action='reply';ticket_id=(Read-Host 'Ticket ID');message=(Read-Host 'Fictional reply')} }
      '4' { $id = Read-Host 'Ticket ID'; if ((Read-Host 'Type CLOSE to confirm') -eq 'CLOSE') { Call-Queue @{action='close';ticket_id=$id} } }
    }
  } while ($choice -ne '0')
} finally { Remove-Variable headers,cred,secret,anon -ErrorAction SilentlyContinue }
