targetScope = 'subscription'

@minLength(1)
@maxLength(64)
@description('Name of the environment which is used to generate a short unique hash used in all resources.')
param environmentName string

@minLength(1)
@description('Primary location for all resources')
param location string

// Optional parameters
@description('Name of the Static Web App')
param staticWebAppName string = ''

@description('SKU for Static Web App')
@allowed([
  'Free'
  'Standard'
])
param staticWebAppSku string = 'Free'

@description('Region for the SQL server. The free database offer locks its region permanently per subscription on first creation.')
param sqlLocation string = location

@description('Public origin of the app (custom domain, e.g. https://trip.example.com). Empty = the Static Web App default hostname. The API accepts state-changing requests only from this origin and uses it for password-reset links.')
param appBaseUrl string = ''

// Required secrets, no defaults: azd turns an unset variable into an empty string, which the minimum-length rule rejects.
@secure()
@minLength(1)
param sqlAdminPassword string

@secure()
@minLength(1)
param sessionSecret string

@description('Comma-separated admin email addresses (also the access-request notification recipients)')
param adminEmails string = 'travel@kingdavidconsulting.com'

@description('Optional EIA API key for the fuel-price history; the EIA_API_KEY app setting is set only when non-empty')
@secure()
param eiaApiKey string = ''

@description('Optional RIDB API key for federal campground search; the RIDB_API_KEY app setting is set only when non-empty')
@secure()
param ridbApiKey string = ''

@description('Custom email sending domain (e.g. example.com). Empty = no custom domain; the Azure-managed domain is used.')
param customEmailDomain string = ''

@description('Local part of the sender address on the custom domain')
param customSenderUsername string = 'rvtrip'

@description('Display name of the sender on the custom domain')
param customSenderDisplayName string = 'RV Trip Planner'

@description('Set to the string true to send from the custom domain (use it once the domain is verified). Turning it on only changes linkedDomains on the communication service, a Modify, so no resource is Replaced or Deleted.')
param useCustomEmailDomain string = 'false'

@description('Existing Azure DNS zone that receives the email verification and DKIM records. Empty = DNS records are not managed here.')
param emailDnsZoneName string = ''

@description('Resource group (same subscription) of the DNS zone')
param emailDnsZoneResourceGroup string = ''

@description('Apex TXT values already on the zone that must be preserved (the apex TXT set is fully owned by the emailDns module)')
param existingApexTxtValues array = [
  'MS=ms76531344'
  'v=spf1 include:spf.protection.outlook.com -all'
  'jptlfq9wh6c6zgb3wykxxzlfg00phpm5'
  'google-site-verification=meqoDQQNAfzllMDTjwZDXo9scXEVdIfO3kPsgMbrwP0'
]

@allowed(['', 'none', 'quarantine', 'reject'])
@description('DMARC policy written to _dmarc on the email DNS zone. Empty = no _dmarc record is managed.')
param emailDmarcPolicy string = 'none'

// Tags that should be applied to all resources
var tags = {
  'azd-env-name': environmentName
}

// Organize resources in a resource group
resource rg 'Microsoft.Resources/resourceGroups@2021-04-01' = {
  name: 'rg-${environmentName}'
  location: location
  tags: tags
}

// Azure Static Web App
module staticWebApp 'core/host/staticwebapp.bicep' = {
  name: 'staticwebapp'
  scope: rg
  params: {
    name: !empty(staticWebAppName) ? staticWebAppName : 'stapp-${uniqueString(rg.id)}'
    location: location
    tags: tags
    sku: staticWebAppSku
    serviceName: 'web'
  }
}

// Azure SQL (serverless, free offer)
module sql 'core/database/sql-server.bicep' = {
  name: 'sql'
  scope: rg
  params: {
    name: 'sql-${uniqueString(rg.id, sqlLocation)}'
    location: sqlLocation
    tags: tags
    administratorLoginPassword: sqlAdminPassword
  }
}

// Azure Communication Services + Email (global resources)
module communication 'core/communication/communication-services.bicep' = {
  name: 'communication'
  scope: rg
  params: {
    name: 'acs-${uniqueString(rg.id)}'
    emailServiceName: 'email-${uniqueString(rg.id)}'
    customEmailDomain: customEmailDomain
    customSenderUsername: customSenderUsername
    customSenderDisplayName: customSenderDisplayName
    useCustomEmailDomain: useCustomEmailDomain
    tags: tags
  }
}

// DNS records for the custom email domain, written into the existing zone (cross-RG, same subscription).
// The deploying identity (local login AND the CI federated identity) needs the DNS Zone Contributor
// role on emailDnsZoneResourceGroup.
module emailDns 'core/communication/email-dns-records.bicep' = if (!empty(customEmailDomain) && !empty(emailDnsZoneName) && !empty(emailDnsZoneResourceGroup)) {
  name: 'email-dns'
  scope: resourceGroup(emailDnsZoneResourceGroup)
  params: {
    dnsZoneName: emailDnsZoneName
    existingApexTxtValues: existingApexTxtValues
    domainVerificationTxt: communication.outputs.domainVerificationTxt
    dkimRecordName: communication.outputs.dkimRecordName
    dkimRecordValue: communication.outputs.dkimRecordValue
    dkim2RecordName: communication.outputs.dkim2RecordName
    dkim2RecordValue: communication.outputs.dkim2RecordValue
    dmarcPolicy: emailDmarcPolicy
    dmarcReportAddress: '${customSenderUsername}@${customEmailDomain}'
  }
}

// Static Web App application settings (the app-settings module)
module appSettings 'core/host/staticwebapp-appsettings.bicep' = {
  name: 'staticwebapp-appsettings'
  scope: rg
  params: {
    staticSiteName: staticWebApp.outputs.name
    communicationServiceName: communication.outputs.name
    sqlServerFqdn: sql.outputs.fqdn
    sqlDatabaseName: sql.outputs.databaseName
    sqlAdminLogin: sql.outputs.administratorLogin
    appBaseUrl: empty(appBaseUrl) ? 'https://${staticWebApp.outputs.defaultHostname}' : appBaseUrl
    acsSenderAddress: communication.outputs.senderAddress
    sqlAdminPassword: sqlAdminPassword
    sessionSecret: sessionSecret
    adminEmails: adminEmails
    eiaApiKey: eiaApiKey
    ridbApiKey: ridbApiKey
  }
}

// Outputs
output AZURE_LOCATION string = location
output AZURE_TENANT_ID string = tenant().tenantId
output AZURE_RESOURCE_GROUP string = rg.name

output STATIC_WEB_APP_NAME string = staticWebApp.outputs.name
output STATIC_WEB_APP_ID string = staticWebApp.outputs.id
output STATIC_WEB_APP_DEFAULT_HOSTNAME string = staticWebApp.outputs.defaultHostname
output STATIC_WEB_APP_URL string = 'https://${staticWebApp.outputs.defaultHostname}'
output AZURE_SQL_SERVER_FQDN string = sql.outputs.fqdn
output AZURE_SQL_DATABASE_NAME string = sql.outputs.databaseName
output AZURE_EMAIL_SERVICE_NAME string = communication.outputs.emailServiceName
output AZURE_CUSTOM_EMAIL_DOMAIN string = communication.outputs.customEmailDomainName
output ACS_SENDER_ADDRESS string = communication.outputs.senderAddress
