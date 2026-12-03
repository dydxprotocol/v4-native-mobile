package exchange.dydx.trading.feature.transfer.injective

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import exchange.dydx.abacus.output.account.SubaccountTransfer
import exchange.dydx.abacus.output.account.TransferRecordType
import exchange.dydx.dydxstatemanager.AbacusStateManagerProtocol
import exchange.dydx.trading.common.DydxViewModel
import exchange.dydx.trading.common.formatter.DydxFormatter
import exchange.dydx.trading.common.navigation.DydxRouter
import exchange.dydx.trading.feature.transfer.injective.DydxInjectiveDepositView.Status
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import javax.inject.Inject
import kotlin.time.Duration.Companion.minutes

@HiltViewModel
class DydxInjectiveDepositViewModel @Inject constructor(
    private val abacusStateManager: AbacusStateManagerProtocol,
    private val formatter: DydxFormatter,
    private val router: DydxRouter,
) : ViewModel(), DydxViewModel {

    companion object {
        private val subaccountDepositTimeout = 2.minutes
    }

    private data class Submission(val status: Status, val errorMessage: String? = null)

    private val submission = MutableStateFlow<Submission?>(null)

    val state: Flow<DydxInjectiveDepositView.ViewState?> =
        combine(
            abacusStateManager.state.account
                .map { it?.injectiveBalances?.usdc ?: 0.0 }
                .distinctUntilChanged(),
            submission,
        ) { usdc, submission ->
            DydxInjectiveDepositView.ViewState(
                status = submission?.status ?: if (usdc > 0.0) Status.Ready else Status.Empty,
                amount = formatter.raw(usdc, digits = 2),
                errorMessage = submission?.errorMessage,
                sendAction = { send() },
                closeAction = { router.navigateBack() },
            )
        }

    private fun send() {
        submission.value = Submission(Status.Sending)
        val existingDepositIds = depositIds(abacusStateManager.state.transfers.value)
        abacusStateManager.commitInjectiveDeposit { success, error, _ ->
            if (success) {
                submission.value = Submission(Status.Depositing)
                awaitSubaccountDeposit(existingDepositIds)
            } else {
                // TODO(localization): show error?.localizedMessage once the gas sponsorship error keys exist
                submission.value = Submission(Status.Failed, error?.message ?: "Something went wrong. Please try again.")
            }
        }
    }

    // The IBC transfer only lands USDC in the dYdX wallet; DydxTransferSubaccountWorker then moves it into the subaccount
    private fun awaitSubaccountDeposit(existingDepositIds: Set<String>) {
        viewModelScope.launch {
            val deposited = withTimeoutOrNull(subaccountDepositTimeout) {
                abacusStateManager.state.transfers
                    .map { depositIds(it) }
                    .first { !existingDepositIds.containsAll(it) }
            }
            submission.value = Submission(if (deposited != null) Status.Sent else Status.Delayed)
        }
    }

    private fun depositIds(transfers: List<SubaccountTransfer>?): Set<String> =
        transfers.orEmpty().filter { it.type == TransferRecordType.DEPOSIT }.map { it.id }.toSet()
}
